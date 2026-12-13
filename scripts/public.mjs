#!/usr/bin/env node
/**
 * Levanta TeleAbierta + su proxy en un túnel HTTPS público de Cloudflare.
 *
 * No hace falta cuenta ni configuración: al terminar imprime una URL
 * https://….trycloudflare.com que puedes abrir en el celular. Como la app y
 * el proxy comparten origen, los canales http:// funcionan sin tocar Ajustes.
 *
 * Uso: npm run public
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, ".cache");
const PORT = String(process.env.PORT || "8080");
const HEALTH = `http://127.0.0.1:${PORT}/health`;

function log(message) {
  process.stdout.write(`${message}\n`);
}

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

async function ensureBuild() {
  if (existsSync(path.join(ROOT, "dist", "index.html"))) return;
  log("• Compilando la app…");
  const build = spawnSync("npm", ["run", "build"], { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
  if (build.status !== 0) fail("No se pudo compilar. Ejecuta «npm run build» y vuelve a intentar.");
}

function cloudflaredAsset() {
  const platform = os.platform();
  const arch = os.arch();

  if (platform === "linux") {
    if (arch === "arm64") return { file: "cloudflared-linux-arm64", archive: false };
    if (arch === "arm") return { file: "cloudflared-linux-arm", archive: false };
    return { file: "cloudflared-linux-amd64", archive: false };
  }
  if (platform === "darwin") {
    return { file: `cloudflared-darwin-${arch === "arm64" ? "arm64" : "amd64"}.tgz`, archive: true };
  }
  if (platform === "win32") {
    return { file: "cloudflared-windows-amd64.exe", archive: false };
  }
  return null;
}

async function ensureCloudflared() {
  const asset = cloudflaredAsset();
  if (!asset) fail(`Plataforma no soportada (${os.platform()} ${os.arch()}).`);

  const binary = path.join(CACHE, os.platform() === "win32" ? "cloudflared.exe" : "cloudflared");
  if (existsSync(binary) && !asset.archive) return binary;

  await fs.mkdir(CACHE, { recursive: true });
  const target = asset.archive ? path.join(CACHE, asset.file) : binary;
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset.file}`;

  log(`• Descargando Cloudflare Tunnel (${asset.file})…`);
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) fail(`No se pudo descargar cloudflared (HTTP ${response.status}).`);
  const data = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(target, data);

  if (asset.archive) {
    const untar = spawnSync("tar", ["-xzf", target, "-C", CACHE], { stdio: "inherit" });
    if (untar.status !== 0) fail("No se pudo extraer cloudflared.");
    await fs.rm(target, { force: true });
    await fs.chmod(binary, 0o755);
  } else if (os.platform() !== "win32") {
    await fs.chmod(binary, 0o755);
  }

  return binary;
}

async function waitForHealth(timeoutMs = 20_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(HEALTH, { cache: "no-store" });
      if (response.ok) return true;
    } catch {
      /* todavía no arranca */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

await ensureBuild();
const binary = await ensureCloudflared();

log("• Iniciando el servidor local…");
const server = spawn(process.execPath, ["server/index.mjs", "--port", PORT], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
});
server.stdout.on("data", (chunk) => process.stdout.write(chunk));
server.stderr.on("data", (chunk) => process.stderr.write(chunk));

if (!(await waitForHealth())) {
  server.kill("SIGTERM");
  fail(`El servidor no respondió en http://127.0.0.1:${PORT}. Prueba con otro puerto: PORT=8090 npm run public`);
}

let tunnelUrl = "";
const tunnel = spawn(binary, ["tunnel", "--url", `http://127.0.0.1:${PORT}`, "--no-autoupdate"], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
});

function scan(line) {
  const match = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
  if (match && !tunnelUrl) {
    tunnelUrl = match[0];
    log("\n──────────────────────────────────────────────────────────");
    log("  TeleAbierta ya está en línea (app + proxy):");
    log(`\n  ${tunnelUrl}\n`);
    log("  Ábrela en el celular. No necesitas configurar nada.");
    log("  Este enlace vive mientras esta terminal esté abierta.");
    log("──────────────────────────────────────────────────────────\n");
  }
}

let tunnelLog = "";

function pipe(stream) {
  let buffer = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      tunnelLog += `${line}\n`;
      if (/trycloudflare|ERR|error|failed/i.test(line)) process.stderr.write(`  [tunnel] ${line}\n`);
      scan(line);
    }
  });
}

pipe(tunnel.stdout);
pipe(tunnel.stderr);

tunnel.on("exit", (code) => {
  if (!tunnelUrl) {
    server.kill("SIGTERM");
    const rateLimited = /429|Tunnelstore request failed/i.test(tunnelLog);
    fail(
      rateLimited
        ? "Cloudflare limitó los túneles temporales (error 429). Espera unos minutos y reintenta con «npm run public», o despliega el Worker con «Deploy to Cloudflare» (ver README)."
        : `El túnel se cerró antes de estar listo (código ${code}). Revisa la conexión y reintenta.`,
    );
  }
  server.kill("SIGTERM");
  process.exit(code ?? 0);
});

server.on("exit", (code) => {
  tunnel.kill("SIGTERM");
  process.exit(code ?? 0);
});

function shutdown() {
  tunnel.kill("SIGTERM");
  server.kill("SIGTERM");
  setTimeout(() => process.exit(0), 300);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
