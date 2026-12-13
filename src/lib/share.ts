import type { Channel } from "../types";
import { groupKey, shortHash, slug } from "./text";

/** Codifica un canal en la URL (#ver=…) para poder compartirlo. */
export function encodeChannel(channel: Channel): string {
  const payload = JSON.stringify({
    n: channel.name,
    u: channel.url,
    l: channel.logo ?? "",
    g: channel.group,
    c: channel.country,
    q: channel.quality ?? "",
    a: channel.altUrls ?? [],
  });

  const bytes = new TextEncoder().encode(payload);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Reconstruye un canal desde #ver=… */
export function decodeChannel(value: string): Channel | null {
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;

    const url = typeof data.u === "string" ? data.u : "";
    if (!/^https?:\/\//i.test(url)) return null;

    const name = typeof data.n === "string" && data.n.trim() ? data.n.trim() : "Canal compartido";
    const logo = typeof data.l === "string" ? data.l : "";
    const country = typeof data.c === "string" ? data.c : "";
    const altUrls = Array.isArray(data.a)
      ? data.a.filter((item): item is string => typeof item === "string" && /^https?:\/\//i.test(item))
      : [];

    return {
      id: `compartido-${slug(name)}-${shortHash(url)}`,
      name,
      url,
      logo: /^https?:\/\//i.test(logo) ? logo : undefined,
      group: groupKey(typeof data.g === "string" ? data.g : undefined),
      country,
      quality: typeof data.q === "string" ? data.q : undefined,
      altUrls: altUrls.length > 0 ? altUrls : undefined,
      origin: "compartido",
    };
  } catch {
    return null;
  }
}

export function shareUrl(channel: Channel): string {
  const { origin, pathname, search } = location;
  return `${origin}${pathname}${search}#ver=${encodeChannel(channel)}`;
}
