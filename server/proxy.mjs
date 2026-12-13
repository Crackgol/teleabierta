import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  CORS_HEADERS,
  isPlaylistUrl,
  looksLikePlaylist,
  rewritePlaylist,
} from "../shared/playlist.mjs";

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 TeleAbierta/1.0";

/** Rangos que nunca deben proxificarse (evita SSRF contra la red local). */
export function isPrivateAddress(ip) {
  if (!isIP(ip)) return false;
  const value = ip.toLowerCase();

  if (value.startsWith("::ffff:")) return isPrivateAddress(value.slice(7));
  if (value === "::" || value === "::1") return true;
  if (value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80")) return true;

  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;

  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast y reservados

  return false;
}

export function isPrivateHostname(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  );
}

async function assertPublicHost(url, allowPrivate) {
  if (allowPrivate) return;
  if (isPrivateHostname(url.hostname)) throw new ProxyError(403, "Host no permitido");
  if (isIP(url.hostname)) {
    if (isPrivateAddress(url.hostname)) throw new ProxyError(403, "IP privada no permitida");
    return;
  }
  const records = await lookup(url.hostname, { all: true }).catch(() => []);
  if (records.length === 0) throw new ProxyError(502, "No se pudo resolver el host");
  if (records.some((r) => isPrivateAddress(r.address))) {
    throw new ProxyError(403, "El host resuelve a una IP privada");
  }
}

/** Emisores que exigen que la petición venga de su propio sitio. */
const ORIGIN_BY_HOST = {
  "stream.atb.com.bo": "https://www.atb.com.bo/",
};

export function originForHost(hostname) {
  return ORIGIN_BY_HOST[String(hostname).toLowerCase()] ?? "";
}

export class ProxyError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(res, status, payload) {
  res.writeHead(status, { ...CORS_HEADERS, "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

/**
 * Maneja GET/HEAD /proxy?url=<url>&ref=<referer opcional>
 */
export async function handleProxy(req, res, options = {}) {
  const allowPrivate = Boolean(options.allowPrivate);
  const allowedHosts = (options.allowedHosts || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    return res.end();
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return json(res, 405, { error: "Método no permitido" });
  }

  let target;
  try {
    const requestUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const raw = requestUrl.searchParams.get("url");
    if (!raw) throw new ProxyError(400, "Falta el parámetro ?url=");
    target = new URL(raw);
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      throw new ProxyError(400, "Solo se permiten URLs http(s)");
    }
    if (allowedHosts.length && !allowedHosts.includes(target.hostname.toLowerCase())) {
      throw new ProxyError(403, "Host fuera de la lista permitida");
    }
    await assertPublicHost(target, allowPrivate);
  } catch (err) {
    const status = err instanceof ProxyError ? err.status : 400;
    return json(res, status, { error: err.message || "URL inválida" });
  }

  const headers = {
    "user-agent": USER_AGENT,
    accept: "*/*",
  };
  if (req.headers.range) headers.range = req.headers.range;

  const referer = new URL(req.url, "http://x").searchParams.get("ref");
  if (referer) {
    try {
      const ref = new URL(referer);
      if (ref.protocol === "http:" || ref.protocol === "https:") {
        headers.referer = ref.href;
        headers.origin = ref.origin;
      }
    } catch {
      /* referer inválido: se ignora */
    }
  }

  if (!headers.origin) {
    const origin = originForHost(target.hostname);
    if (origin) {
      headers.origin = origin.replace(/\/$/, "");
      headers.referer = origin;
    }
  }

  let upstream;
  const controller = new AbortController();
  const headerTimeout = setTimeout(() => controller.abort(), 20_000);
  try {
    upstream = await fetch(target, {
      headers,
      redirect: "follow",
      signal: controller.signal,
    });
  } catch (err) {
    return json(res, 502, { error: `No se pudo conectar: ${err.message}` });
  } finally {
    clearTimeout(headerTimeout);
  }

  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-expose-headers", "content-length, content-range, accept-ranges");
  res.setHeader("x-proxy-target", target.hostname);

  const contentType = upstream.headers.get("content-type") || "";
  const playlist =
    /mpegurl/i.test(contentType) || isPlaylistUrl(target.href) || isPlaylistUrl(upstream.url || "");

  if (playlist) {
    let text;
    try {
      text = await upstream.text();
    } catch {
      return json(res, 502, { error: "No se pudo leer el playlist" });
    }

    if (!looksLikePlaylist(text)) {
      // Algunos portales responden 200 con una página HTML cuando bloquean o
      // limitan la petición. Devolvemos error para que el reproductor pruebe
      // otra señal en vez de quedarse esperando un manifiesto inválido.
      return json(res, 502, { error: "El emisor no devolvió un playlist válido" });
    }

    const base = upstream.url || target.href;
    const body = rewritePlaylist(text, base, (abs) => `/proxy?url=${encodeURIComponent(abs)}`);
    res.writeHead(upstream.status === 200 ? 200 : upstream.status, {
      ...CORS_HEADERS,
      "content-type": "application/vnd.apple.mpegurl",
      "cache-control": "no-store",
    });
    return res.end(body);
  }

  const responseHeaders = { ...CORS_HEADERS };
  if (contentType) responseHeaders["content-type"] = contentType;
  const acceptRanges = upstream.headers.get("accept-ranges");
  if (acceptRanges) responseHeaders["accept-ranges"] = acceptRanges;
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) responseHeaders["content-range"] = contentRange;

  // fetch descomprime el cuerpo, así que content-length solo es fiable sin gzip.
  const contentEncoding = upstream.headers.get("content-encoding");
  const contentLength = upstream.headers.get("content-length");
  if (contentLength && !contentEncoding) responseHeaders["content-length"] = contentLength;
  if (!upstream.headers.get("cache-control")) {
    responseHeaders["cache-control"] = "public, max-age=15";
  }

  res.writeHead(upstream.status, responseHeaders);

  if (req.method === "HEAD" || !upstream.body) return res.end();

  try {
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch {
    res.destroy();
  }
}

export function createProxyHandler(options = {}) {
  return (req, res) => {
    handleProxy(req, res, options).catch((err) => {
      if (!res.headersSent) json(res, 500, { error: err.message });
      else res.destroy();
    });
  };
}
