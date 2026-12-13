export interface Country {
  code: string;
  name: string;
  flag: string;
}

export const COUNTRIES: Country[] = [
  { code: "bo", name: "Bolivia", flag: "🇧🇴" },
  { code: "ar", name: "Argentina", flag: "🇦🇷" },
  { code: "cl", name: "Chile", flag: "🇨🇱" },
  { code: "co", name: "Colombia", flag: "🇨🇴" },
  { code: "mx", name: "México", flag: "🇲🇽" },
  { code: "pe", name: "Perú", flag: "🇵🇪" },
  { code: "ec", name: "Ecuador", flag: "🇪🇨" },
  { code: "py", name: "Paraguay", flag: "🇵🇾" },
  { code: "uy", name: "Uruguay", flag: "🇺🇾" },
  { code: "ve", name: "Venezuela", flag: "🇻🇪" },
  { code: "es", name: "España", flag: "🇪🇸" },
  { code: "br", name: "Brasil", flag: "🇧🇷" },
];

/** Grupo que carga el chip «Latinoamérica». */
export const LATAM = ["bo", "ar", "cl", "co", "mx", "pe", "ec", "py", "uy", "ve"];

const BY_CODE = new Map(COUNTRIES.map((country) => [country.code, country]));

export function getCountry(code: string): Country | undefined {
  return BY_CODE.get(code);
}

export function countryName(code: string): string {
  return BY_CODE.get(code)?.name ?? "";
}

export function countryFlag(code: string): string {
  return BY_CODE.get(code)?.flag ?? "🌐";
}

export function detectCountry(): string {
  const locale = (navigator.languages && navigator.languages[0]) || navigator.language || "";
  const region = locale.split("-")[1]?.toLowerCase();
  if (region && BY_CODE.has(region)) return region;
  return "bo";
}
