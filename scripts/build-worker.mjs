#!/usr/bin/env node
/**
 * Genera worker/index.js autocontenido a partir de shared/playlist.mjs y
 * worker/app.mjs, para poder pegarlo en el panel de Cloudflare sin imports.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const shared = await fs.readFile(path.join(ROOT, "shared/playlist.mjs"), "utf8");
const app = await fs.readFile(path.join(ROOT, "worker/app.mjs"), "utf8");

const sharedInline = shared
  .replace(/^export\s+/gm, "")
  .replace(/\n{3,}/g, "\n\n")
  .trim();

const appInline = app
  .replace(/import\s*\{[\s\S]*?\}\s*from\s*"\.\.\/shared\/playlist\.mjs";\s*\n?/, "")
  .trim();

const banner = `/* ------------------------------------------------------------------
 * TeleAbierta — proxy HLS para Cloudflare Workers
 * ARCHIVO GENERADO: no lo edites a mano.
 * Fuente: shared/playlist.mjs + worker/app.mjs
 * Regenerar con: npm run worker:build
 * ------------------------------------------------------------------ */
`;

const output = `${banner}\n${sharedInline}\n\n${appInline}\n`;

await fs.writeFile(path.join(ROOT, "worker/index.js"), output, "utf8");
console.log(`worker/index.js generado (${output.length} bytes)`);
