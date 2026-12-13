import type { Channel } from "../types";
import { COUNTRIES } from "./countries";
import { entriesToChannels, isPayTv, parseM3U } from "./m3u";

const IPTV_BASE = "https://iptv-org.github.io/iptv/countries";
const CACHE_NAME = "teleabierta-playlists-v1";
const TTL = 3 * 60 * 60 * 1000; // 3 horas

const MEMORY = new Map<string, Channel[]>();

export function iptvUrl(code: string): string {
  return `${IPTV_BASE}/${code}.m3u`;
}

async function openCache(): Promise<Cache | null> {
  try {
    if (typeof caches === "undefined") return null;
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

function channelsFrom(text: string, code: string): Channel[] {
  return entriesToChannels(parseM3U(text), code);
}

/**
 * Canales de un país. Usa memoria → Cache API → red, y cae a la copia
 * guardada si iptv-org no responde.
 */
export async function getCountryChannels(code: string, options: { force?: boolean } = {}): Promise<Channel[]> {
  if (!options.force) {
    const memory = MEMORY.get(code);
    if (memory) return memory;
  }

  const url = iptvUrl(code);
  const cache = await openCache();
  const cached = cache ? await cache.match(url) : undefined;
  const cachedAt = cached ? Number(cached.headers.get("x-cached-at") ?? 0) : 0;

  if (!options.force && cached && Date.now() - cachedAt < TTL) {
    const list = channelsFrom(await cached.text(), code);
    if (list.length > 0) {
      MEMORY.set(code, list);
      return list;
    }
  }

  try {
    const response = await fetch(url, { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    const list = channelsFrom(text, code);
    if (list.length === 0) throw new Error("Playlist vacía");
    MEMORY.set(code, list);

    if (cache) {
      const saved = new Response(text, {
        headers: {
          "content-type": "audio/x-mpegurl",
          "x-cached-at": String(Date.now()),
        },
      });
      await cache.put(url, saved).catch(() => undefined);
    }

    return list;
  } catch (error) {
    if (cached) {
      const list = channelsFrom(await cached.text(), code);
      if (list.length > 0) {
        MEMORY.set(code, list);
        return list;
      }
    }
    throw error;
  }
}

/** Borra la copia en memoria y en caché de un país. */
export async function refreshCountry(code: string): Promise<void> {
  MEMORY.delete(code);
  const cache = await openCache();
  if (cache) await cache.delete(iptvUrl(code)).catch(() => undefined);
}

function isChannel(value: unknown): value is Channel {
  if (!value || typeof value !== "object") return false;
  const channel = value as Record<string, unknown>;
  return (
    typeof channel.id === "string" &&
    typeof channel.name === "string" &&
    typeof channel.url === "string" &&
    /^https?:\/\//i.test(channel.url)
  );
}

/** Catálogo mínimo incluido en la app, por si no hay red la primera vez. */
export async function getFallbackChannels(): Promise<Channel[]> {
  try {
    const response = await fetch(new URL("./data/fallback.json", document.baseURI));
    if (!response.ok) return [];
    const data: unknown = await response.json();
    if (!Array.isArray(data)) return [];
    return data.filter(isChannel).filter((channel) => !isPayTv(channel.name));
  } catch {
    return [];
  }
}

export function knownCountry(code: string): string {
  return COUNTRIES.some((country) => country.code === code) ? code : "bo";
}
