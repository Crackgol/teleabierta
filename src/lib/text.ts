const GROUP_LABELS: Record<string, string> = {
  news: "Noticias",
  general: "General",
  sports: "Deportes",
  music: "Música",
  kids: "Infantil",
  culture: "Cultura",
  movies: "Cine",
  series: "Series",
  entertainment: "Entretenimiento",
  education: "Educación",
  religious: "Religioso",
  shop: "Compras",
  travel: "Viajes",
  weather: "Clima",
  documentary: "Documentales",
  family: "Familia",
  auto: "Motor",
  business: "Negocios",
  legislative: "Legislativo",
  science: "Ciencia",
  lifestyle: "Estilo de vida",
  animation: "Animación",
  comedy: "Comedia",
  cooking: "Cocina",
  diy: "Hágalo usted mismo",
  classic: "Clásicos",
  outdoors: "Aire libre",
  relax: "Relax",
};

/** Normaliza «News» o « Noticias » a una clave estable. */
export function groupKey(raw?: string): string {
  // iptv-org usa «News», «culture;documentary» o «News, Live»: nos quedamos
  // con la primera categoría para que los filtros no se fragmenten.
  const value = (raw ?? "").split(/[;,]/)[0].trim().toLowerCase();
  if (!value || value === "undefined" || value === "none") return "otras";
  return value;
}

export function groupLabel(key: string): string {
  if (!key || key === "otras") return "Otros";
  return GROUP_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

/** Texto sin acentos y en minúsculas, para buscar. */
export function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function slug(value: string): string {
  const result = normalize(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return result || "canal";
}

export function shortHash(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36);
}

export function initialsOf(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "TV";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function hueFor(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) % 360;
  }
  return hash;
}
