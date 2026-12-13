export interface Channel {
  /** Identificador estable dentro del catálogo */
  id: string;
  name: string;
  url: string;
  /** Señales alternativas para reintentar si la principal falla */
  altUrls?: string[];
  /** Canal destacado (se muestra primero) */
  featured?: boolean;
  logo?: string;
  /** Categoría normalizada: news, sports, general… */
  group: string;
  /** Categoría original del playlist */
  groupRaw?: string;
  /** Código ISO-3166-1 alfa-2 en minúsculas */
  country: string;
  /** Resolución detectada, p. ej. "720p" */
  quality?: string;
  tvgId?: string;
  origin: "iptv-org" | "local" | "compartido";
}
