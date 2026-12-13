import type { Channel } from "../types";
import { groupKey, normalize, shortHash, slug } from "./text";

export interface M3UEntry {
  attrs: Record<string, string>;
  name: string;
  url: string;
  group?: string;
}

const ATTR_RE = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g;
const QUALITY_RE = /(?:^|[\s(])(\d{3,4})p(?=[\s)]|$)/i;

/** Separa los atributos del título en una línea #EXTINF, respetando comas dentro de comillas. */
function splitExtinf(body: string): { meta: string; title: string } {
  let quoted = false;
  for (let i = 0; i < body.length; i += 1) {
    const char = body[i];
    if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) {
      return { meta: body.slice(0, i), title: body.slice(i + 1) };
    }
  }
  return { meta: body, title: "" };
}

/**
 * Parser de listas M3U/M3U8 tolerante: acepta CRLF, BOM, #EXTGRP y
 * atributos con comas dentro de comillas.
 */
export function parseM3U(input: string): M3UEntry[] {
  const lines = input.replace(/^\uFEFF/, "").split(/\r?\n/);
  const entries: M3UEntry[] = [];
  let pending: M3UEntry | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("#EXTINF")) {
      const body = line.slice(line.indexOf(":") + 1);
      const { meta, title } = splitExtinf(body);
      const attrs: Record<string, string> = {};
      for (const match of meta.matchAll(ATTR_RE)) {
        attrs[match[1].toLowerCase()] = match[2];
      }
      pending = {
        attrs,
        name: title.trim() || attrs["tvg-name"] || "",
        url: "",
        group: attrs["group-title"],
      };
      continue;
    }

    if (line.startsWith("#EXTGRP:")) {
      if (pending && !pending.group) pending.group = line.slice(8).trim();
      continue;
    }

    if (line.startsWith("#")) continue;

    if (pending) {
      pending.url = line;
      entries.push(pending);
      pending = null;
    }
  }

  return entries;
}

/** Quita la resolución y etiquetas tipo «[Not 24/7]» del nombre visible. */
export function cleanName(name: string): string {
  return name
    .replace(/\s*\(\s*\d{3,4}p\s*\)/gi, "")
    .replace(/\s*\[\s*(?:not\s*24\/7|geo[^\]]*|offline|dead)[^\]]*\]/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function qualityOf(name: string): string | undefined {
  const match = QUALITY_RE.exec(name);
  if (!match) return undefined;
  return `${match[1]}p`;
}

function buildId(entry: M3UEntry, country: string): string {
  const tvgId = entry.attrs["tvg-id"];
  if (tvgId) return slug(tvgId);
  return `${country}-${slug(entry.name)}-${shortHash(entry.url)}`;
}

/**
 * El proyecto difunde señal abierta: descartamos marcas de TV de pago que
 * aparecen mezcladas en las listas públicas y cualquier contenido adulto.
 */
const PAY_TV_RE = new RegExp(
  `(?:^|[\\s\\-_.,:/|(])(?:${[
    "a&e",
    "axn",
    "amc",
    "adult swim",
    "animal planet",
    "bein sports?",
    "canal\\s*\\+",
    "cartoon network",
    "cinemax",
    "cinecanal",
    "comedy central",
    "dazn",
    "dhe",
    "discovery(\\s+(kids|home(\\s*&\\s*health)?|theater|world|turbo|science))?",
    "disney(\\s+(junior|xd|channel))?",
    "direc?tv sports",
    "dsports",
    "el gourmet",
    "espn\\d*",
    "europa europa",
    "film\\s*&\\s*arts",
    "food network",
    "fox(\\s+(sports|life|premium|deportes))?",
    "fxm?",
    "glitz",
    "golden(\\s+edge)?",
    "hbo(\\s+(max|2|plus|family|signature))?",
    "hgtv",
    "history(\\s+(2|channel))?",
    "hola tv",
    "investigation discovery",
    "lifetime",
    "mas chic",
    "movistar(\\s+(laliga|deportes|plus|golf|cine|series))?",
    "mtv(\\s+live)?",
    "nat geo(\\s+wild)?",
    "national geographic",
    "nick(elodeon)?",
    "paramount(\\s+network)?",
    "pasiones",
    "showtime",
    "sony(\\s+channel)?",
    "space",
    "star channel",
    "star life",
    "star series",
    "starz",
    "studio universal",
    "syfy",
    "tbs",
    "tcm",
    "telefe internacional",
    "telemundo internacional",
    "tlc",
    "tl novelas",
    "tnt(\\s+(series|novelas|sports))?",
    "trutv",
    "tyc sports",
    "universal(\\s+(channel|cinema|premiere))?",
    "usa network",
    "vh1",
    "warner(\\s+(channel|tv))?",
  ].join("|")})(?=$|[\\s\\-_.,:/|)])`,
  "i",
);

const ADULT_RE = /\b(?:xxx|adult(?:os?|o)?|porn\w*|er[oó]tic[oa]s?|playboy|brazzers|hustler|penthouse)\b/i;

export function isPayTv(name: string): boolean {
  const value = normalize(name);
  if (!value) return false;
  if (ADULT_RE.test(value)) return true;
  if (/(^|\s)e!(\s|$)/.test(value)) return true;
  return PAY_TV_RE.test(value);
}

function isAdultGroup(raw?: string): boolean {
  const key = groupKey(raw);
  return key === "xxx" || key === "adult" || key === "adultos" || key === "erotico";
}


/**
 * Convierte entradas de un playlist de país en canales listos para la UI.
 * Descarta protocolos no reproducibles y duplicados.
 */
export function entriesToChannels(entries: M3UEntry[], country: string): Channel[] {
  const byId = new Set<string>();
  const byUrl = new Set<string>();
  const channels: Channel[] = [];

  for (const entry of entries) {
    const url = entry.url.trim();
    if (!/^https?:\/\//i.test(url)) continue;

    const name = cleanName(entry.name);
    if (!name) continue;
    if (isPayTv(name) || isAdultGroup(entry.group)) continue;

    const id = buildId(entry, country);
    if (byId.has(id) || byUrl.has(url)) continue;

    byId.add(id);
    byUrl.add(url);

    const logo = entry.attrs["tvg-logo"];
    channels.push({
      id,
      name,
      url,
      logo: logo && /^https?:\/\//i.test(logo) ? logo : undefined,
      group: groupKey(entry.group),
      groupRaw: entry.group,
      country,
      quality: qualityOf(entry.name),
      tvgId: entry.attrs["tvg-id"],
      origin: "iptv-org",
    });
  }

  return channels;
}
