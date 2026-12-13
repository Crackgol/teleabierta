import {
  CORS_HEADERS,
  isPlaylistUrl,
  looksLikePlaylist,
  rewritePlaylist,
} from "../shared/playlist.mjs";

/**
 * Proxy HLS para Cloudflare Workers.
 *
 * Despliegue:
 *   npx wrangler deploy
 * o copia worker/index.js (generado) en el panel de Cloudflare.
 *
 * Variables opcionales:
 *   ALLOWED_HOSTS = "ejemplo.com,otro.com"  (lista blanca de hosts)
 */

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 TeleAbierta/1.0";

/** Emisores que exigen que la petición venga de su propio sitio. */
const ORIGIN_BY_HOST = {
  "stream.atb.com.bo": "https://www.atb.com.bo/",
};

function originForHost(hostname) {
  return ORIGIN_BY_HOST[String(hostname).toLowerCase()] ?? "";
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === "/" || url.pathname === "/health") {
      return json({
        ok: true,
        service: "teleabierta-proxy",
        runtime: "cloudflare-worker",
        usage: "/proxy?url=https://ejemplo.com/vivo.m3u8",
      });
    }

    if (url.pathname !== "/proxy") {
      return json({ error: "Ruta no encontrada. Usa /proxy?url=<enlace>" }, 404);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "Método no permitido" }, 405);
    }

    const raw = url.searchParams.get("url");
    if (!raw) return json({ error: "Falta el parámetro ?url=" }, 400);

    let target;
    try {
      target = new URL(raw);
    } catch {
      return json({ error: "URL inválida" }, 400);
    }

    if (target.protocol !== "http:" && target.protocol !== "https:") {
      return json({ error: "Solo se permiten URLs http(s)" }, 400);
    }

    if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(target.hostname)) {
      return json({ error: "Host no permitido" }, 403);
    }

    const allowed = String((env && env.ALLOWED_HOSTS) || "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    if (allowed.length && !allowed.includes(target.hostname.toLowerCase())) {
      return json({ error: "Host fuera de la lista permitida" }, 403);
    }

    const headers = new Headers({
      "user-agent": USER_AGENT,
      accept: "*/*",
    });

    const range = request.headers.get("range");
    if (range) headers.set("range", range);

    const referer = url.searchParams.get("ref");
    if (referer) {
      try {
        const ref = new URL(referer);
        if (ref.protocol === "http:" || ref.protocol === "https:") {
          headers.set("referer", ref.href);
          headers.set("origin", ref.origin);
        }
      } catch {
        /* se ignora */
      }
    }

    if (!headers.has("origin")) {
      const origin = originForHost(target.hostname);
      if (origin) {
        headers.set("origin", origin.replace(/\/$/, ""));
        headers.set("referer", origin);
      }
    }

    let upstream;
    try {
      upstream = await fetch(target.href, {
        headers,
        redirect: "follow",
        cf: { cacheTtl: 0 },
      });
    } catch (err) {
      return json({ error: `No se pudo conectar: ${err.message}` }, 502);
    }

    const contentType = upstream.headers.get("content-type") || "";
    const playlist =
      /mpegurl/i.test(contentType) || isPlaylistUrl(target.href) || isPlaylistUrl(upstream.url || "");

    if (playlist) {
      let text;
      try {
        text = await upstream.text();
      } catch {
        return json({ error: "No se pudo leer el playlist" }, 502);
      }

      if (!looksLikePlaylist(text)) {
        return json({ error: "El emisor no devolvió un playlist válido" }, 502);
      }

      const body = rewritePlaylist(text, upstream.url || target.href, (abs) => {
        return `/proxy?url=${encodeURIComponent(abs)}`;
      });
      return new Response(body, {
        status: upstream.status === 200 ? 200 : upstream.status,
        headers: {
          ...CORS_HEADERS,
          "content-type": "application/vnd.apple.mpegurl",
          "cache-control": "no-store",
        },
      });
    }

    const responseHeaders = new Headers(CORS_HEADERS);
    if (contentType) responseHeaders.set("content-type", contentType);
    // No copiamos content-length/encoding: Workers ya descomprime el cuerpo.
    for (const header of ["accept-ranges", "content-range"]) {
      const value = upstream.headers.get(header);
      if (value) responseHeaders.set(header, value);
    }
    responseHeaders.set("cache-control", upstream.headers.get("cache-control") || "public, max-age=15");

    return new Response(request.method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  },
};
