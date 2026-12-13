import "./style.css";

import type { Channel } from "./types";
import { getCountryChannels, getFallbackChannels, refreshCountry } from "./lib/channels";
import { COUNTRIES, LATAM, countryName, detectCountry, getCountry } from "./lib/countries";
import { applyFeaturedBo, featuredRank } from "./lib/featured";
import { Player, type PlayerDetail, type PlayerStatus } from "./lib/player";
import { normalizeProxy, probeProxy } from "./lib/proxy";
import { decodeChannel, encodeChannel, shareUrl } from "./lib/share";
import { store } from "./lib/storage";
import { groupLabel, hueFor, initialsOf, normalize } from "./lib/text";

/* -------------------------------------------------------------------------- */
/*  Estado                                                                     */
/* -------------------------------------------------------------------------- */

const PAGE = 120;

type LoadStatus = "loading" | "ok" | "error";
type View = "country" | "favorites";

interface State {
  view: View;
  country: string;
  group: string;
  query: string;
  limit: number;
  loading: boolean;
  favorites: Channel[];
  channels: Map<string, Channel[]>;
  status: Map<string, LoadStatus>;
  proxyBase: string;
  alwaysProxy: boolean;
}

function loadFavorites(): Channel[] {
  const raw = store.get<unknown>("ta:favorites", []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is Channel => {
    if (!item || typeof item !== "object") return false;
    const channel = item as Partial<Channel>;
    return typeof channel.id === "string" && typeof channel.name === "string" && typeof channel.url === "string" && /^https?:\/\//i.test(channel.url);
  });
}

const savedCountry = store.get<string>("ta:country", "");

const state: State = {
  view: "country",
  country: getCountry(savedCountry) ? savedCountry : detectCountry(),
  group: "all",
  query: "",
  limit: PAGE,
  loading: false,
  favorites: loadFavorites(),
  channels: new Map(),
  status: new Map(),
  proxyBase: "",
  alwaysProxy: store.get<boolean>("ta:always-proxy", false),
};

let loadGeneration = 0;

/* -------------------------------------------------------------------------- */
/*  DOM                                                                        */
/* -------------------------------------------------------------------------- */

function $<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Elemento no encontrado: ${selector}`);
  return element;
}

const grid = $("#grid");
const skeletons = $("#skeletons");
const empty = $("#empty");
const emptyText = $("#emptyText");
const emptyReset = $("#emptyReset");
const statusEl = $("#status");
const countEl = $("#count");
const countryChips = $("#countryChips");
const groupChips = $("#groupChips");
const sentinel = $("#sentinel");
const searchInput = $<HTMLInputElement>("#searchInput");
const searchClear = $<HTMLButtonElement>("#searchClear");
const installBtn = $<HTMLButtonElement>("#installBtn");
const settingsBtn = $<HTMLButtonElement>("#settingsBtn");
const proxyHint = $("#proxyHint");
const hintProxyBtn = $<HTMLButtonElement>("#hintProxyBtn");
const hintClose = $<HTMLButtonElement>("#hintClose");
const toastEl = $("#toast");

const playerDialog = $<HTMLDialogElement>("#playerDialog");
const video = $<HTMLVideoElement>("#video");
const overlay = $("#playerOverlay");
const spinner = overlay.querySelector<HTMLElement>(".spinner");
const playerMsg = $("#playerMsg");
const notice = $("#pNotice");
const noticeText = $("#pNoticeText");
const pTitle = $("#pTitle");
const pMeta = $("#pMeta");
const pLogo = $<HTMLImageElement>("#pLogo");
const pLogoWrap = $("#pLogoWrap");
const pInitials = $("#pInitials");
const pFav = $<HTMLButtonElement>("#pFav");
const pCopy = $<HTMLButtonElement>("#pCopy");
const pVlc = $<HTMLButtonElement>("#pVlc");
const pUnmute = $<HTMLButtonElement>("#pUnmute");
const pProxy = $<HTMLButtonElement>("#pProxy");
const pWarning = $("#pWarning");
const pRetry = $<HTMLButtonElement>("#pRetry");
const pOpenSettings = $<HTMLButtonElement>("#pOpenSettings");
const pClose = $<HTMLButtonElement>("#pClose");
const pRelated = $("#pRelated");
const pRelatedSection = $("#pRelatedSection");

const settingsDialog = $<HTMLDialogElement>("#settingsDialog");
const settingsForm = $<HTMLFormElement>("#settingsForm");
const proxyInput = $<HTMLInputElement>("#proxyInput");
const alwaysProxy = $<HTMLInputElement>("#alwaysProxy");
const proxyStatus = $("#proxyStatus");
const proxyTest = $<HTMLButtonElement>("#proxyTest");
const resetBtn = $<HTMLButtonElement>("#resetBtn");

const collator = new Intl.Collator("es", { sensitivity: "base", numeric: true });

/* -------------------------------------------------------------------------- */
/*  Utilidades de UI                                                           */
/* -------------------------------------------------------------------------- */

let toastTimer = 0;

function toast(message: string): void {
  toastEl.textContent = message;
  toastEl.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("is-visible"), 2800);
}

interface ChipOptions {
  label: string;
  active: boolean;
  flag?: string;
  badge?: string;
  loading?: boolean;
  title?: string;
  onClick: () => void;
}

function makeChip(options: ChipOptions): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = options.loading ? "chip chip--loading" : "chip";
  button.setAttribute("aria-pressed", String(options.active));
  if (options.title) button.title = options.title;

  if (options.flag) {
    const flag = document.createElement("span");
    flag.className = "chip__flag";
    flag.textContent = options.flag;
    flag.setAttribute("aria-hidden", "true");
    button.append(flag);
  }

  button.append(document.createTextNode(options.label));

  if (options.badge) {
    const badge = document.createElement("span");
    badge.className = "chip__badge";
    badge.textContent = options.badge;
    button.append(badge);
  }

  button.addEventListener("click", options.onClick);
  return button;
}

function baseChannels(): Channel[] {
  if (state.view === "favorites") return state.favorites;
  if (state.country === "latam") {
    return LATAM.flatMap((code) => state.channels.get(code) ?? []);
  }
  return state.channels.get(state.country) ?? [];
}

function filteredChannels(): Channel[] {
  const seen = new Set<string>();
  let list = baseChannels().filter((channel) => {
    if (seen.has(channel.id) || seen.has(channel.url)) return false;
    seen.add(channel.id);
    seen.add(channel.url);
    return true;
  });

  if (state.group !== "all") {
    list = list.filter((channel) => channel.group === state.group);
  }

  const query = normalize(state.query);
  if (query) {
    list = list.filter(
      (channel) => normalize(channel.name).includes(query) || normalize(groupLabel(channel.group)).includes(query),
    );
  }

  const rank = (channel: Channel): number => {
    const value = featuredRank(channel.name);
    return value === -1 ? 999 : value;
  };
  return list.sort((a, b) => rank(a) - rank(b) || collator.compare(a.name, b.name));
}

function findChannel(id: string): Channel | null {
  for (const list of state.channels.values()) {
    const hit = list.find((channel) => channel.id === id);
    if (hit) return hit;
  }
  return state.favorites.find((channel) => channel.id === id) ?? null;
}

function isFavorite(id: string): boolean {
  return state.favorites.some((channel) => channel.id === id);
}

function setFavState(button: HTMLElement, active: boolean): void {
  button.setAttribute("aria-pressed", String(active));
  button.textContent = active ? "★" : "☆";
  button.setAttribute("aria-label", active ? "Quitar de favoritos" : "Añadir a favoritos");
  button.title = active ? "Quitar de favoritos" : "Añadir a favoritos";
}

/* -------------------------------------------------------------------------- */
/*  Render                                                                     */
/* -------------------------------------------------------------------------- */

function renderCountryChips(): void {
  const isLatam = state.view === "country" && state.country === "latam";
  const codes = state.country === "latam" ? LATAM : [state.country];

  const items: HTMLButtonElement[] = [
    makeChip({
      label: state.favorites.length > 0 ? `Favoritos · ${state.favorites.length}` : "Favoritos",
      flag: "★",
      active: state.view === "favorites",
      onClick: showFavorites,
    }),
    makeChip({
      label: "Latinoamérica",
      active: isLatam,
      loading: isLatam && codes.some((code) => state.status.get(code) === "loading"),
      onClick: () => void selectCountry("latam"),
    }),
  ];

  for (const country of COUNTRIES) {
    const active = state.view === "country" && state.country === country.code;
    items.push(
      makeChip({
        label: country.name,
        active,
        loading: active && state.status.get(country.code) === "loading",
        onClick: () => {
          const failed = state.status.get(country.code) === "error";
          const retry = active && failed;
          void selectCountry(country.code, { force: retry });
        },
      }),
    );
  }

  countryChips.replaceChildren(...items);
}

function renderGroupChips(): void {
  const counts = new Map<string, number>();
  for (const channel of baseChannels()) {
    counts.set(channel.group, (counts.get(channel.group) ?? 0) + 1);
  }

  if (state.group !== "all" && !counts.has(state.group)) state.group = "all";

  const items: HTMLButtonElement[] = [
    makeChip({ label: "Todos", active: state.group === "all", onClick: () => setGroup("all") }),
  ];

  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || collator.compare(groupLabel(a[0]), groupLabel(b[0])));
  for (const [key, count] of groups) {
    items.push(
      makeChip({
        label: groupLabel(key),
        badge: String(count),
        active: state.group === key,
        onClick: () => setGroup(key),
      }),
    );
  }

  groupChips.replaceChildren(...items);
}

function renderGrid(): void {
  const items = filteredChannels();
  const visible = items.slice(0, state.limit);

  const fragment = document.createDocumentFragment();
  for (const channel of visible) fragment.append(createCard(channel));
  grid.replaceChildren(fragment);

  const codes = state.view === "favorites" ? [] : state.country === "latam" ? LATAM : [state.country];
  const loading = codes.some((code) => state.status.get(code) === "loading");
  state.loading = loading;

  const isEmpty = items.length === 0;
  const firstLoad = loading && baseChannels().length === 0;
  skeletons.classList.toggle("is-visible", firstLoad);
  empty.hidden = !isEmpty || firstLoad;

  if (isEmpty) {
    if (state.view === "favorites") {
      emptyText.textContent = "Todavía no guardaste canales. Toca la estrella ☆ de cualquier canal para tenerlo a mano.";
    } else if (state.query) {
      emptyText.textContent = `No encontramos canales para «${state.query}».`;
    } else if (state.status.get(state.country) === "error") {
      emptyText.textContent = "No se pudo cargar el catálogo. Revisa tu conexión o toca el país para reintentar.";
    } else {
      emptyText.textContent = "Prueba con otro país, categoría o búsqueda.";
    }
  }

  countEl.textContent = items.length > 0 ? `${items.length} ${items.length === 1 ? "canal" : "canales"}` : "";
  sentinel.hidden = state.limit >= items.length;
}

function updateStatus(): void {
  const codes = state.view === "favorites" ? [] : state.country === "latam" ? LATAM : [state.country];
  const loading = codes.filter((code) => state.status.get(code) === "loading");
  const errors = codes.filter((code) => state.status.get(code) === "error");
  state.loading = loading.length > 0;

  if (state.view === "favorites") {
    statusEl.textContent = "";
    statusEl.className = "status";
    statusEl.removeAttribute("title");
    return;
  }

  if (loading.length > 0) {
    statusEl.textContent = codes.length > 1 ? `Cargando ${codes.length - loading.length}/${codes.length}…` : "Cargando canales…";
    statusEl.className = "status status--busy";
    statusEl.removeAttribute("title");
    return;
  }

  if (errors.length > 0) {
    statusEl.textContent = `No se pudo cargar: ${errors.map(countryName).join(", ")}. Toca el país para reintentar.`;
    statusEl.className = "status status--error";
    statusEl.title = "Toca el país para reintentar";
    return;
  }

  statusEl.textContent = "";
  statusEl.className = "status";
  statusEl.removeAttribute("title");
}

const HINT_KEY = "ta:hint-proxy-dismissed";

function updateProxyHint(): void {
  if (store.get<boolean>(HINT_KEY, false) || state.proxyBase || location.protocol !== "https:") {
    proxyHint.hidden = true;
    return;
  }
  proxyHint.hidden = !baseChannels().some((channel) => channel.url.startsWith("http://"));
}

function renderAll(): void {
  renderCountryChips();
  renderGroupChips();
  renderGrid();
  updateStatus();
  updateProxyHint();
}

function createCard(channel: Channel): HTMLElement {
  const card = document.createElement("article");
  card.className = "card";
  card.tabIndex = 0;
  card.dataset.id = channel.id;
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", `Ver ${channel.name} en vivo`);

  const media = document.createElement("div");
  media.className = "card__media";

  const initials = document.createElement("span");
  initials.className = "card__initials";
  initials.textContent = initialsOf(channel.name);
  initials.style.color = `hsl(${hueFor(channel.id)} 85% 74%)`;
  media.append(initials);

  if (channel.logo) {
    const image = document.createElement("img");
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("load", () => initials.remove(), { once: true });
    image.addEventListener("error", () => image.remove(), { once: true });
    image.src = channel.logo;
    media.append(image);
  }

  if (channel.quality) {
    const badge = document.createElement("span");
    badge.className = "card__badge";
    badge.textContent = channel.quality;
    media.append(badge);
  }

  const fav = document.createElement("button");
  fav.type = "button";
  fav.className = "fav";
  setFavState(fav, isFavorite(channel.id));
  media.append(fav);

  const meta = document.createElement("div");
  meta.className = "card__meta";
  const title = document.createElement("h3");
  title.textContent = channel.name;
  const sub = document.createElement("p");
  const country = channel.country
    ? countryName(channel.country) || channel.country.toUpperCase()
    : "";
  sub.textContent = [country, groupLabel(channel.group)].filter(Boolean).join(" · ");
  meta.append(title, sub);

  card.append(media, meta);
  return card;
}

function setGroup(group: string): void {
  state.group = group;
  state.limit = PAGE;
  renderGroupChips();
  renderGrid();
}

function showFavorites(): void {
  state.view = "favorites";
  state.group = "all";
  state.query = "";
  state.limit = PAGE;
  searchInput.value = "";
  searchClear.hidden = true;
  renderAll();
}

/* -------------------------------------------------------------------------- */
/*  Carga de catálogo                                                          */
/* -------------------------------------------------------------------------- */

async function loadFallback(codes: string[]): Promise<number> {
  const fallback = await getFallbackChannels();
  const wanted = new Set(codes);
  let added = 0;

  for (const channel of fallback) {
    if (!wanted.has(channel.country)) continue;
    const list = state.channels.get(channel.country) ?? [];
    list.push(channel);
    state.channels.set(channel.country, list);
    state.status.set(channel.country, "ok");
    added += 1;
  }

  return added;
}

async function selectCountry(code: string, options: { force?: boolean } = {}): Promise<void> {
  const generation = (loadGeneration += 1);
  const country = getCountry(code) ? code : "bo";

  state.view = "country";
  state.country = country;
  state.group = "all";
  state.query = "";
  state.limit = PAGE;
  searchInput.value = "";
  searchClear.hidden = true;
  store.set("ta:country", country);

  const codes = country === "latam" ? [...LATAM] : [country];

  if (options.force) {
    for (const target of codes) {
      state.channels.delete(target);
      state.status.delete(target);
      await refreshCountry(target);
    }
    if (generation !== loadGeneration) return;
  }

  for (const target of codes) {
    if (!state.channels.has(target)) state.status.set(target, "loading");
  }

  renderAll();
  requestAnimationFrame(() => {
    countryChips
      .querySelector<HTMLElement>('.chip[aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  });

  await Promise.all(
    codes.map(async (target) => {
      if (state.channels.has(target)) {
        state.status.set(target, "ok");
        return;
      }
      try {
        let list = await getCountryChannels(target, { force: options.force });
        if (target === "bo") list = await applyFeaturedBo(list);
        if (generation !== loadGeneration) return;
        state.channels.set(target, list);
        state.status.set(target, "ok");
      } catch {
        if (generation !== loadGeneration) return;
        state.status.set(target, "error");
      }
      if (generation === loadGeneration) renderAll();
    }),
  );

  if (generation !== loadGeneration) return;

  if (baseChannels().length === 0) {
    const added = await loadFallback(codes);
    if (generation !== loadGeneration) return;
    if (added > 0) toast("Sin conexión con el catálogo: mostrando canales de respaldo");
  }

  renderAll();

  if (options.force && baseChannels().length > 0) toast("Catálogo actualizado");
}

/* -------------------------------------------------------------------------- */
/*  Reproductor                                                                */
/* -------------------------------------------------------------------------- */

const player = new Player(video);
let currentChannel: Channel | null = null;

function showNotice(message: string, hint?: PlayerDetail["hint"]): void {
  notice.hidden = false;
  noticeText.textContent = message;
  pOpenSettings.hidden = hint !== "proxy";
}

function setPlayerHeader(channel: Channel): void {
  pTitle.textContent = channel.name;
  const countryLabel = channel.country
    ? countryName(channel.country) || channel.country.toUpperCase()
    : "";

  pMeta.textContent = [
    countryLabel,
    groupLabel(channel.group),
    channel.quality ?? "",
  ]
    .filter(Boolean)
    .join(" · ");

  const hue = `hsl(${hueFor(channel.id)} 85% 74%)`;
  pInitials.textContent = initialsOf(channel.name);
  pInitials.style.color = hue;
  pLogoWrap.style.borderColor = `hsl(${hueFor(channel.id)} 60% 45% / 0.35)`;

  if (channel.logo) {
    pLogo.hidden = true;
    pLogo.alt = "";
    pLogo.referrerPolicy = "no-referrer";
    pLogo.onload = () => {
      pLogo.hidden = false;
      pInitials.classList.add("is-hidden");
    };
    pLogo.onerror = () => {
      pLogo.hidden = true;
      pInitials.classList.remove("is-hidden");
    };
    pInitials.classList.remove("is-hidden");
    pLogo.src = channel.logo;
  } else {
    pLogo.hidden = true;
    pLogo.removeAttribute("src");
    pInitials.classList.remove("is-hidden");
  }
}

function updateFavButton(): void {
  if (!currentChannel) return;
  const active = isFavorite(currentChannel.id);
  pFav.setAttribute("aria-pressed", String(active));
  pFav.textContent = active ? "★ En favoritos" : "☆ Favorito";
}

function renderRelated(channel: Channel): void {
  const pool = [...baseChannels(), ...(state.channels.get(channel.country) ?? [])];
  const seen = new Set<string>([channel.url]);
  const picks: Channel[] = [];

  const passes: Channel[][] = [
    pool.filter((item) => item.country === channel.country && item.group === channel.group),
    pool.filter((item) => item.country === channel.country),
    pool,
  ];

  for (const list of passes) {
    for (const item of list) {
      if (picks.length >= 12) break;
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      picks.push(item);
    }
    if (picks.length >= 12) break;
  }

  pRelatedSection.hidden = picks.length === 0;
  pRelated.replaceChildren(
    ...picks.map((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mini";

      const media = document.createElement("div");
      media.className = "mini__media";
      const span = document.createElement("span");
      span.textContent = initialsOf(item.name);
      span.style.color = `hsl(${hueFor(item.id)} 85% 74%)`;
      media.append(span);

      if (item.logo) {
        const image = document.createElement("img");
        image.alt = "";
        image.loading = "lazy";
        image.referrerPolicy = "no-referrer";
        image.addEventListener("load", () => span.remove(), { once: true });
        image.addEventListener("error", () => image.remove(), { once: true });
        image.src = item.logo;
        media.append(image);
      }

      const label = document.createElement("p");
      label.textContent = item.name;
      button.append(media, label);
      button.addEventListener("click", () => openChannel(item));
      return button;
    }),
  );
}

function openChannel(channel: Channel, options: { updateHash?: boolean } = {}): void {
  currentChannel = channel;

  setPlayerHeader(channel);
  updateFavButton();
  renderRelated(channel);

  notice.hidden = true;
  pWarning.hidden = true;
  pWarning.textContent = "";
  overlay.classList.remove("is-hidden");
  if (spinner) spinner.hidden = false;
  playerMsg.textContent = "Conectando…";
  pProxy.setAttribute("aria-pressed", "false");

  if (!playerDialog.open) {
    playerDialog.showModal();
    document.body.classList.add("no-scroll");
  }

  if (options.updateHash !== false) {
    history.replaceState(null, "", `#ver=${encodeChannel(channel)}`);
  }

  player.open(channel, { proxyBase: state.proxyBase, forceProxy: state.alwaysProxy });
  pProxy.setAttribute("aria-pressed", String(player.usingProxy));
  pUnmute.hidden = !video.muted;
}

player.onWarning = (message: string) => {
  pWarning.textContent = message;
  pWarning.hidden = false;
};

player.onStatus = (status: PlayerStatus, detail?: PlayerDetail) => {
  if (status === "loading") {
    notice.hidden = true;
    pWarning.hidden = true;
    overlay.classList.remove("is-hidden");
    if (spinner) spinner.hidden = false;
    playerMsg.textContent = detail?.message ?? "Conectando…";
    return;
  }

  if (status === "playing") {
    overlay.classList.add("is-hidden");
    return;
  }

  if (status === "error") {
    overlay.classList.add("is-hidden");
    showNotice(detail?.message ?? "No se pudo reproducir el canal.", detail?.hint);
  }
};

function toggleFavorite(id: string): void {
  const channel = findChannel(id) ?? (currentChannel?.id === id ? currentChannel : null);
  if (!channel) return;

  const index = state.favorites.findIndex((item) => item.id === id);
  const added = index < 0;
  if (added) state.favorites.push(channel);
  else state.favorites.splice(index, 1);

  store.set("ta:favorites", state.favorites);

  for (const card of grid.querySelectorAll<HTMLElement>(".card")) {
    if (card.dataset.id !== id) continue;
    const button = card.querySelector<HTMLElement>(".fav");
    if (button) setFavState(button, added);
  }

  updateFavButton();
  renderCountryChips();

  if (state.view === "favorites") {
    state.limit = Math.max(PAGE, state.favorites.length);
    renderGrid();
    updateStatus();
  }

  toast(added ? "Añadido a favoritos ★" : "Quitado de favoritos");
}

async function copyShareLink(): Promise<void> {
  if (!currentChannel) return;
  const url = shareUrl(currentChannel);
  try {
    await navigator.clipboard.writeText(url);
    toast("Enlace copiado");
  } catch {
    window.prompt("Copia el enlace del canal:", url);
  }
}

/* -------------------------------------------------------------------------- */
/*  Ajustes                                                                    */
/* -------------------------------------------------------------------------- */

function openSettings(): void {
  proxyInput.value = state.proxyBase;
  alwaysProxy.checked = state.alwaysProxy;
  proxyStatus.textContent = "";
  proxyStatus.className = "status";
  settingsDialog.showModal();
}

settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const submitter = (event as SubmitEvent).submitter as HTMLButtonElement | null;

  if (submitter?.value !== "save") {
    settingsDialog.close();
    return;
  }

  const raw = proxyInput.value.trim();
  const normalized = raw ? normalizeProxy(raw) : "";
  if (raw && !normalized) {
    proxyStatus.textContent = "Esa URL no es válida";
    proxyStatus.className = "status status--error";
    return;
  }

  state.proxyBase = normalized;
  state.alwaysProxy = alwaysProxy.checked;
  store.set("ta:proxy", normalized);
  store.set("ta:always-proxy", state.alwaysProxy);
  settingsDialog.close();
  updateProxyHint();
  toast(normalized ? "Proxy guardado" : "Proxy desactivado");

  if (playerDialog.open && currentChannel) {
    player.open(currentChannel, { proxyBase: state.proxyBase, forceProxy: state.alwaysProxy });
  }
});

proxyTest.addEventListener("click", async () => {
  const value = normalizeProxy(proxyInput.value);
  if (!value) {
    proxyStatus.textContent = "Escribe una URL primero";
    proxyStatus.className = "status status--error";
    return;
  }

  proxyStatus.textContent = "Probando…";
  proxyStatus.className = "status status--busy";
  const ok = await probeProxy(value);
  proxyStatus.textContent = ok ? "Responde correctamente ✓" : "No respondió ✗";
  proxyStatus.className = ok ? "status" : "status status--error";
});

resetBtn.addEventListener("click", () => {
  if (!window.confirm("¿Restablecer el proxy y las preferencias de reproducción?")) return;
  store.remove("ta:proxy");
  store.remove("ta:always-proxy");
  state.proxyBase = "";
  state.alwaysProxy = false;
  proxyInput.value = "";
  alwaysProxy.checked = false;
  proxyStatus.textContent = "Ajustes restablecidos";
  proxyStatus.className = "status";
});

settingsBtn.addEventListener("click", openSettings);
pOpenSettings.addEventListener("click", openSettings);
hintProxyBtn.addEventListener("click", openSettings);
hintClose.addEventListener("click", () => {
  store.set(HINT_KEY, true);
  proxyHint.hidden = true;
});
pClose.addEventListener("click", () => playerDialog.close());

playerDialog.addEventListener("click", (event) => {
  if (event.target === playerDialog) playerDialog.close();
});

playerDialog.addEventListener("close", () => {
  player.close();
  currentChannel = null;
  document.body.classList.remove("no-scroll");
  if (location.hash.startsWith("#ver=")) {
    history.replaceState(null, "", `${location.pathname}${location.search}`);
  }
});

video.addEventListener("volumechange", () => {
  pUnmute.hidden = !video.muted;
});

pUnmute.addEventListener("click", () => {
  video.muted = false;
  video.volume = 1;
  void video.play().catch(() => undefined);
});

pFav.addEventListener("click", () => {
  if (currentChannel) toggleFavorite(currentChannel.id);
});

pCopy.addEventListener("click", () => void copyShareLink());

pVlc.addEventListener("click", () => {
  if (!currentChannel) return;
  toast("Abriendo en VLC…");
  window.location.href = `vlc://${currentChannel.url}`;
});

pRetry.addEventListener("click", () => {
  notice.hidden = true;
  pWarning.hidden = true;
  pWarning.textContent = "";
  overlay.classList.remove("is-hidden");
  if (spinner) spinner.hidden = false;
  playerMsg.textContent = "Reintentando…";
  player.retry();
});

pProxy.addEventListener("click", () => {
  if (!state.proxyBase) {
    toast("Primero configura un proxy");
    openSettings();
    return;
  }
  if (!currentChannel) return;
  notice.hidden = true;
  pProxy.setAttribute("aria-pressed", "true");
  if (!player.useProxy()) {
    player.open(currentChannel, { proxyBase: state.proxyBase, forceProxy: true });
  }
});

/* -------------------------------------------------------------------------- */
/*  Interacción con el catálogo                                                */
/* -------------------------------------------------------------------------- */

grid.addEventListener("click", (event) => {
  const target = event.target as Element;
  const card = target.closest<HTMLElement>(".card");
  if (!card) return;

  if (target.closest(".fav")) {
    if (card.dataset.id) toggleFavorite(card.dataset.id);
    return;
  }

  const channel = card.dataset.id ? findChannel(card.dataset.id) : null;
  if (channel) openChannel(channel);
});

grid.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const target = event.target as HTMLElement;
  if (target.closest(".fav")) return;
  const card = target.closest<HTMLElement>(".card");
  if (!card) return;
  event.preventDefault();
  const channel = card.dataset.id ? findChannel(card.dataset.id) : null;
  if (channel) openChannel(channel);
});

let searchTimer = 0;

searchInput.addEventListener("input", () => {
  searchClear.hidden = searchInput.value.length === 0;
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    state.query = searchInput.value.trim();
    state.limit = PAGE;
    renderGrid();
  }, 120);
});

searchInput.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    searchInput.value = "";
    state.query = "";
    searchClear.hidden = true;
    renderGrid();
  }
});

searchClear.addEventListener("click", () => {
  searchInput.value = "";
  state.query = "";
  searchClear.hidden = true;
  searchInput.focus();
  renderGrid();
});

emptyReset.addEventListener("click", () => {
  state.query = "";
  state.group = "all";
  searchInput.value = "";
  searchClear.hidden = true;
  if (state.view === "favorites") showFavorites();
  else renderAll();
});

new IntersectionObserver(
  (entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    if (state.limit >= filteredChannels().length) return;
    state.limit += PAGE;
    renderGrid();
  },
  { rootMargin: "700px" },
).observe(sentinel);

document.addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.ctrlKey || event.metaKey) return;
  if (playerDialog.open || settingsDialog.open) return;
  const active = document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
  event.preventDefault();
  searchInput.focus();
});

/* -------------------------------------------------------------------------- */
/*  Enlaces compartidos                                                        */
/* -------------------------------------------------------------------------- */

function openFromHash(): boolean {
  const match = /(?:^#|&)ver=([^&]+)/.exec(location.hash);
  if (!match) return false;

  const channel = decodeChannel(decodeURIComponent(match[1]));
  if (!channel) {
    toast("Ese enlace no es válido");
    return false;
  }

  openChannel(channel, { updateHash: false });
  return true;
}

window.addEventListener("hashchange", () => {
  if (location.hash.startsWith("#ver=")) openFromHash();
});

/* -------------------------------------------------------------------------- */
/*  Proxy y PWA                                                                */
/* -------------------------------------------------------------------------- */

async function detectProxy(): Promise<void> {
  const saved = String(store.get<string>("ta:proxy", "") ?? "");
  const configured = normalizeProxy(saved || String(import.meta.env.VITE_PROXY_URL ?? ""));
  if (configured) {
    state.proxyBase = configured;
    return;
  }

  // La raíz del origen sirve tanto la app como /proxy y /health.
  const sameOrigin = new URL("/", document.baseURI).href;
  if (await probeProxy(sameOrigin, 1600)) state.proxyBase = sameOrigin;
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let installPrompt: InstallPromptEvent | null = null;

const isStandalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

if (!isStandalone && isIOS) installBtn.hidden = false;

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event as InstallPromptEvent;
  if (!isStandalone) installBtn.hidden = false;
});

installBtn.addEventListener("click", async () => {
  if (installPrompt) {
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    installPrompt = null;
    installBtn.hidden = true;
    toast(choice.outcome === "accepted" ? "¡App instalada!" : "Instalación cancelada");
    return;
  }
  openSettings();
  toast("En iPhone: Compartir → Añadir a pantalla de inicio");
});

function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(new URL("sw.js", document.baseURI), { scope: "./" }).catch(() => undefined);
  });
}

/* -------------------------------------------------------------------------- */
/*  Arranque                                                                   */
/* -------------------------------------------------------------------------- */

async function init(): Promise<void> {
  for (const code of state.country === "latam" ? LATAM : [state.country]) {
    state.status.set(code, "loading");
  }
  renderCountryChips();
  renderGroupChips();
  renderGrid();
  updateStatus();

  await detectProxy();
  await selectCountry(state.country);

  if (!openFromHash()) {
    // sin enlace compartido: vista normal
  }

  registerServiceWorker();

  window.addEventListener("online", () => {
    if (state.channels.size === 0) void selectCountry(state.country, { force: true });
  });
}

void init();
