import type { Channel } from "../types";
import { getFallbackChannels } from "./channels";
import { normalize } from "./text";

/**
 * Canales bolivianos que siempre van primero, en este orden. Se usan las
 * señales curadas de la app y, si alguna falla, las URLs del catálogo en vivo
 * quedan como alternativas.
 */
const BO_ORDER = ["unitel", "bolivision", "bolivia tv", "atb", "red uno", "cadena a", "abya yala"];

export function featuredRank(name: string): number {
  const key = normalize(name);
  if (!key) return -1;
  return BO_ORDER.findIndex((alias) => key.startsWith(alias));
}

/** Mezcla los canales curados con el catálogo en vivo sin duplicar los destacados. */
export function mergeFeaturedBo(live: Channel[], curated: Channel[]): Channel[] {
  const picked: Channel[] = [];

  for (const alias of BO_ORDER) {
    const base = curated.find((channel) => normalize(channel.name).startsWith(alias));
    if (!base) continue;

    const matches = live.filter((channel) => normalize(channel.name).startsWith(alias));
    // Solo se usan las alternativas curadas: las URLs del catálogo en vivo
    // cambian a diario y muchas ya están caídas.
    const altUrls = [...new Set(base.altUrls ?? [])].filter((url) => url !== base.url);

    picked.push({
      ...base,
      featured: true,
      logo: base.logo ?? matches.find((channel) => channel.logo)?.logo,
      quality: base.quality ?? matches.find((channel) => channel.quality)?.quality,
      altUrls: altUrls.length > 0 ? altUrls : undefined,
    });
  }

  if (picked.length === 0) return live;

  const pickedRanks = new Set(picked.map((channel) => featuredRank(channel.name)));
  const rest = live.filter((channel) => !pickedRanks.has(featuredRank(channel.name)));
  return [...picked, ...rest];
}

let fallbackPromise: Promise<Channel[]> | null = null;

function fallbackOnce(): Promise<Channel[]> {
  fallbackPromise ??= getFallbackChannels();
  return fallbackPromise;
}

/** Aplica el bloque destacado de Bolivia a una lista recién descargada. */
export async function applyFeaturedBo(live: Channel[]): Promise<Channel[]> {
  try {
    const fallback = await fallbackOnce();
    return mergeFeaturedBo(
      live,
      fallback.filter((channel) => channel.country === "bo"),
    );
  } catch {
    return live;
  }
}
