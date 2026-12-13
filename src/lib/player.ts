import type Hls from "hls.js";
import type { ErrorData } from "hls.js";

import type { Channel } from "../types";
import { isMixedContent, normalizeProxy, proxify } from "./proxy";

type HlsModule = typeof import("hls.js");

export type PlayerStatus = "idle" | "loading" | "playing" | "error";

export interface PlayerDetail {
  message?: string;
  hint?: "proxy" | "network" | "format";
}

export interface PlayerOptions {
  proxyBase: string;
  forceProxy: boolean;
}

/**
 * Reproductor HLS tolerante a fallos:
 *  - usa hls.js cuando está disponible y deja el HLS nativo a Safari/iOS
 *  - reintenta automáticamente a través del proxy si el acceso directo falla
 *  - evita mezclar http:// dentro de una página https://
 */
export class Player {
  private readonly video: HTMLVideoElement;
  private hls: Hls | null = null;
  private hlsModule: HlsModule | null = null;
  private channel: Channel | null = null;
  private options: PlayerOptions = { proxyBase: "", forceProxy: false };
  private triedProxy = false;
  private generation = 0;
  private proxied = false;

  onStatus: (status: PlayerStatus, detail?: PlayerDetail) => void = () => undefined;

  constructor(video: HTMLVideoElement) {
    this.video = video;

    video.addEventListener("playing", () => {
      if (this.channel) this.onStatus("playing");
    });

    video.addEventListener("error", () => {
      // Los errores de hls.js se gestionan aparte.
      if (!this.channel || this.hls) return;
      if (!this.video.currentSrc && !this.video.getAttribute("src")) return;
      this.fail("No se pudo reproducir el canal.", "network");
    });
  }

  get current(): Channel | null {
    return this.channel;
  }

  get usingProxy(): boolean {
    return this.proxied;
  }

  open(channel: Channel, options: PlayerOptions): void {
    const generation = (this.generation += 1);
    this.channel = channel;
    this.options = { ...options, proxyBase: normalizeProxy(options.proxyBase) };
    this.forceProxy(options.forceProxy);
    this.triedProxy = false;

    const insecure = isMixedContent(channel.url);
    const mustProxy = options.forceProxy || insecure;

    if (mustProxy && !this.options.proxyBase) {
      this.onStatus("error", {
        message: insecure
          ? "Este canal transmite por HTTP y el navegador bloquea el contenido mixto. Configura un proxy para verlo."
          : "Activaste «usar el proxy siempre», pero no hay ningún proxy configurado.",
        hint: "proxy",
      });
      return;
    }

    void this.start(channel.url, mustProxy, generation);
  }

  retry(): void {
    if (!this.channel) return;
    const generation = this.generation += 1;
    this.triedProxy = false;
    const insecure = isMixedContent(this.channel.url);
    const mustProxy = this.options.forceProxy || insecure;
    if (mustProxy && !this.options.proxyBase) {
      this.open(this.channel, this.options);
      return;
    }
    void this.start(this.channel.url, mustProxy, generation);
  }

  close(): void {
    this.generation += 1;
    this.channel = null;
    this.proxied = false;
    this.destroyHls();
    this.video.pause();
    this.video.muted = false;
    this.onStatus("idle");
  }

  /** Fuerza proxy para el canal actual (botón «Usar proxy»). */
  useProxy(): boolean {
    if (!this.channel || !this.options.proxyBase) return false;
    this.options = { ...this.options, forceProxy: true };
    this.triedProxy = false;
    void this.start(this.channel.url, true, (this.generation += 1));
    return true;
  }

  private forceProxy(value: boolean): void {
    this.options = { ...this.options, forceProxy: value };
  }

  private async start(url: string, viaProxy: boolean, generation: number): Promise<void> {
    this.destroyHls();
    this.proxied = viaProxy;

    const source = viaProxy ? proxify(url, this.options.proxyBase) : url;
    const progressive = /\.(mp4|m4v|webm|ogg|ogv|mov|mkv)(?:$|[?#])/i.test(source);

    this.onStatus("loading", { message: viaProxy ? "Conectando a través del proxy…" : "Conectando…" });

    if (!progressive) {
      let module: HlsModule;
      try {
        module = await import("hls.js");
      } catch {
        this.fail("No se pudo cargar el reproductor HLS.", "format");
        return;
      }

      if (generation !== this.generation) return;

      if (!module.default.isSupported()) {
        this.video.src = source;
        void this.attemptPlay();
        return;
      }

      this.hlsModule = module;
      const hls = new module.default({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 45,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        manifestLoadingTimeOut: 15_000,
        manifestLoadingMaxRetry: 1,
        levelLoadingMaxRetry: 1,
        fragLoadingMaxRetry: 2,
        fragLoadingTimeOut: 22_000,
      });

      this.hls = hls;
      hls.on(module.Events.ERROR, (_event, data) => this.handleError(data, generation, viaProxy));
      hls.on(module.Events.MANIFEST_PARSED, () => this.attemptPlay());
      hls.loadSource(source);
      hls.attachMedia(this.video);
      return;
    }

    // HLS nativo (Safari/iOS) o archivo progresivo.
    this.video.src = source;
    void this.attemptPlay();
  }

  private handleError(data: ErrorData, generation: number, viaProxy: boolean): void {
    if (generation !== this.generation || !data.fatal) return;

    this.destroyHls();

    if (!viaProxy && this.options.proxyBase && !this.triedProxy) {
      this.triedProxy = true;
      void this.start(this.channel?.url ?? "", true, (this.generation += 1));
      return;
    }

    const types = this.hlsModule?.ErrorTypes;
    const isNetwork = types ? data.type === types.NETWORK_ERROR : data.type === "networkError";
    const isMedia = types ? data.type === types.MEDIA_ERROR : data.type === "mediaError";

    const message = isNetwork
      ? "No se pudo conectar con el canal. Puede estar caído o bloquear el acceso desde tu red."
      : isMedia
        ? "El canal usa un formato que este navegador no puede reproducir."
        : "El canal dejó de responder.";

    this.fail(message, isMedia ? "format" : "network");
  }

  private fail(message: string, hint: PlayerDetail["hint"]): void {
    this.destroyHls();
    this.onStatus("error", { message, hint });
  }

  private destroyHls(): void {
    if (this.hls) {
      try {
        this.hls.destroy();
      } catch {
        /* ignorado */
      }
      this.hls = null;
    }
    if (this.video.getAttribute("src") || this.video.currentSrc) {
      this.video.removeAttribute("src");
      this.video.load();
    }
  }

  private async attemptPlay(): Promise<void> {
    const generation = this.generation;
    try {
      await this.video.play();
    } catch (error) {
      if (generation !== this.generation) return;
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        // Autoplay con sonido bloqueado: arrancamos silenciados.
        this.video.muted = true;
        try {
          await this.video.play();
        } catch {
          /* el usuario tendrá que pulsar play */
        }
      }
    }
  }
}
