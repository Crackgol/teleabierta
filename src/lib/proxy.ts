/**
 * Utilidades del proxy HLS.
 *
 * El proxy acepta `?url=<enlace>` y devuelve el playlist con las URLs
 * reescritas, de modo que hls.js siga pidiendo todo a través del proxy.
 */

/** Limpia y valida una URL de proxy escrita por el usuario. */
export function normalizeProxy(value: string): string {
  let candidate = value.trim();
  if (!candidate) return "";

  if (candidate.includes("{url}")) {
    return /^https?:\/\//i.test(candidate) ? candidate : "";
  }

  // Si trae un esquema que no sea http(s), se rechaza (ftp:, data:, etc.).
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate) && !/^https?:\/\//i.test(candidate)) return "";
  if (!/^https?:\/\//i.test(candidate)) candidate = `https://${candidate}`;

  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    // Quitamos barras finales; el path se conserva (rutas personalizadas).
    return url.href.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

/** Quita el sufijo /proxy para llegar a la raíz del servicio. */
function proxyRoot(proxyBase: string): string {
  const base = proxyBase.replace(/\/+$/, "");
  return base.replace(/\/proxy$/i, "");
}

/** Construye la URL proxificada de un stream. */
export function proxify(target: string, proxyBase: string): string {
  if (!proxyBase) return target;
  if (proxyBase.includes("{url}")) {
    return proxyBase.replace("{url}", encodeURIComponent(target));
  }
  const base = proxyBase.replace(/\/+$/, "");
  // El usuario puede pegar tanto la raíz como la ruta terminada en /proxy.
  if (/\/proxy$/i.test(base)) return `${base}?url=${encodeURIComponent(target)}`;
  return `${base}/proxy?url=${encodeURIComponent(target)}`;
}

/** Comprueba que el proxy responde. */
export async function probeProxy(proxyBase: string, timeoutMs = 7000): Promise<boolean> {
  const base = normalizeProxy(proxyBase);
  if (!base) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const health = base.includes("{url}") ? base.replace("{url}", "") : `${proxyRoot(base)}/health`;
    const response = await fetch(health, { signal: controller.signal, cache: "no-store" });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Un stream http:// no se puede cargar desde una página https://. */
export function isMixedContent(url: string): boolean {
  return location.protocol === "https:" && url.startsWith("http://");
}
