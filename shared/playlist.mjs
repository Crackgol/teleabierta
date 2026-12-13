/**
 * Utilidades compartidas por el proxy de Node y el Worker de Cloudflare.
 * Nada de dependencias: solo Web APIs (URL, TextDecoder).
 */

/**
 * Convierte una URL relativa en absoluta usando la URL del playlist.
 * Devuelve null si el resultado no es http(s) (p. ej. data: o blob:).
 */
export function absolutize(raw, base) {
  if (!raw || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim(), base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Reescribe un playlist HLS para que todas las URLs (segmentos, sub-playlists,
 * claves de cifrado, init maps y variantes de audio) pasen por `wrap`.
 *
 * @param {string} text  Contenido del .m3u8
 * @param {string} baseUrl URL real desde la que se descargó el playlist
 * @param {(absoluteUrl: string) => string} wrap Envoltorio (p. ej. /proxy?url=)
 * @returns {string} Playlist reescrito
 */
export function rewritePlaylist(text, baseUrl, wrap) {
  const normalized = text.replace(/^\uFEFF/, "");
  const out = [];

  for (const line of normalized.split(/\r?\n/)) {
    const trimmed = line.trim();

    if (!trimmed) {
      out.push("");
      continue;
    }

    if (trimmed.startsWith("#")) {
      // #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, #EXT-X-I-FRAME-STREAM-INF...
      out.push(
        trimmed.replace(/URI="([^"]*)"/gi, (match, uri) => {
          const abs = absolutize(uri, baseUrl);
          return abs ? `URI="${wrap(abs)}"` : match;
        }),
      );
      continue;
    }

    const abs = absolutize(trimmed, baseUrl);
    out.push(abs ? wrap(abs) : trimmed);
  }

  return out.join("\n");
}

/** ¿El texto parece un playlist HLS? */
export function looksLikePlaylist(text) {
  return /^\s*#EXTM3U/.test(text.slice(0, 64));
}

/** ¿La URL termina en .m3u8? */
export function isPlaylistUrl(url) {
  try {
    return /\.m3u8?$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/** Cabeceras CORS comunes. */
export const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "access-control-allow-headers": "range, origin, accept, content-type",
  "access-control-expose-headers": "content-length, content-range, accept-ranges",
};
