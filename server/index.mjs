#!/usr/bin/env node
/**
 * Servidor local de TeleAbierta:
 *   - sirve la app compilada (dist/)
 *   - expone /proxy para reproducir streams HLS que el navegador no puede abrir
 *
 * Uso:
 *   npm run build && npm start
 *   npm start -- --port 9000 --allow-private
 */
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createProxyHandler } from "./proxy.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const port = Number(args.port || process.env.PORT || 8080);
const host = String(args.host || process.env.HOST || "0.0.0.0");
const serveStatic = !args["no-static"] && process.env.NO_STATIC !== "1";

const proxyHandler = createProxyHandler({
  allowPrivate: Boolean(args["allow-private"]) || process.env.ALLOW_PRIVATE === "1",
  allowedHosts: process.env.ALLOWED_HOSTS || "",
});

async function serveFile(res, filePath, status = 200) {
  const stat = await fsp.stat(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const headers = {
    "content-type": MIME[ext] || "application/octet-stream",
    "content-length": stat.size,
    "cache-control": filePath.includes(`${path.sep}assets${path.sep}`)
      ? "public, max-age=31536000, immutable"
      : "no-cache",
  };
  res.writeHead(status, headers);
  fs.createReadStream(filePath).pipe(res);
}

function sendText(res, status, text) {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
  res.end(text);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const { pathname } = url;

  if (pathname === "/health" || pathname === "/proxy/health") {
    res.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "cache-control": "no-store",
    });
    res.end(JSON.stringify({ ok: true, service: "teleabierta-proxy", version: 1 }));
    return;
  }

  if (pathname === "/proxy") {
    proxyHandler(req, res);
    return;
  }

  if (!serveStatic) {
    sendText(res, 404, "Servidor proxy de TeleAbierta. La app se sirve aparte.\n");
    return;
  }

  if (!fs.existsSync(path.join(DIST, "index.html"))) {
    sendText(
      res,
      503,
      "Todavía no existe dist/. Ejecuta:\n\n  npm run build\n  npm start\n",
    );
    return;
  }

  try {
    const relative = decodeURIComponent(pathname).replace(/^\/+/, "");
    const candidate = path.resolve(DIST, relative || "index.html");
    if (candidate !== DIST && !candidate.startsWith(DIST + path.sep)) {
      sendText(res, 403, "Ruta no permitida");
      return;
    }

    let target = candidate;
    if (pathname.endsWith("/")) target = path.join(candidate, "index.html");

    let stat = await fsp.stat(target).catch(() => null);
    if (!stat) {
      // SPA: cualquier ruta desconocida devuelve el index.
      target = path.join(DIST, "index.html");
      stat = await fsp.stat(target);
      await serveFile(res, target, 200);
      return;
    }
    if (stat.isDirectory()) {
      target = path.join(target, "index.html");
      stat = await fsp.stat(target);
    }
    await serveFile(res, target);
  } catch (err) {
    sendText(res, 500, `Error del servidor: ${err.message}`);
  }
});

server.requestTimeout = 0;
server.headersTimeout = 65_000;

server.listen(port, host, () => {
  const shownHost = host === "0.0.0.0" ? "localhost" : host;
  console.log("\n  TeleAbierta\n");
  console.log(`  Local:   http://${shownHost}:${port}`);

  if (host === "0.0.0.0") {
    const nets = os.networkInterfaces();
    for (const entries of Object.values(nets)) {
      for (const net of entries || []) {
        if (net.family === "IPv4" && !net.internal) {
          console.log(`  Celular: http://${net.address}:${port}  (misma red Wi-Fi)`);
        }
      }
    }
  }

  console.log(`\n  Proxy:   http://${shownHost}:${port}/proxy?url=...`);
  if (!serveStatic) console.log("  Modo solo proxy (sin archivos estáticos).");
  console.log("\n  Ctrl+C para detener.\n");
});
