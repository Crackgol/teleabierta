import { describe, expect, it } from "vitest";

// @ts-expect-error módulo JS sin tipos, compartido con el Worker
import { absolutize, looksLikePlaylist, rewritePlaylist } from "../shared/playlist.mjs";

const BASE = "https://cdn.example.com/live/canal/index.m3u8?token=abc";
const wrap = (url: string) => `/proxy?url=${encodeURIComponent(url)}`;

describe("absolutize", () => {
  it("resuelve relativas y rechaza otros protocolos", () => {
    expect(absolutize("seg-1.ts", BASE)).toBe("https://cdn.example.com/live/canal/seg-1.ts");
    expect(absolutize("../seg-2.ts", BASE)).toBe("https://cdn.example.com/live/seg-2.ts");
    expect(absolutize("https://otro.example/x.ts", BASE)).toBe("https://otro.example/x.ts");
    expect(absolutize("data:text/plain,hola", BASE)).toBeNull();
    expect(absolutize("", BASE)).toBeNull();
  });
});

describe("rewritePlaylist", () => {
  it("reescribe segmentos, claves, init maps y sub-playlists", () => {
    const input = [
      "#EXTM3U",
      "#EXT-X-VERSION:3",
      '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
      '#EXT-X-MAP:URI="init.mp4"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="audio/spa.m3u8"',
      "#EXTINF:6,",
      "seg1.ts",
      "#EXTINF:6,",
      "https://otro.example.com/seg2.ts",
      "#EXTINF:6,",
      "../seg3.ts",
      "#EXT-X-ENDLIST",
    ].join("\n");

    const output = rewritePlaylist(input, BASE, wrap);

    expect(output).toContain(`URI="${wrap("https://cdn.example.com/live/canal/key.bin")}"`);
    expect(output).toContain(`URI="${wrap("https://cdn.example.com/live/canal/init.mp4")}"`);
    expect(output).toContain(`URI="${wrap("https://cdn.example.com/live/canal/audio/spa.m3u8")}"`);
    expect(output).toContain(wrap("https://cdn.example.com/live/canal/seg1.ts"));
    expect(output).toContain(wrap("https://otro.example.com/seg2.ts"));
    expect(output).toContain(wrap("https://cdn.example.com/live/seg3.ts"));
    expect(output).toContain("#EXT-X-ENDLIST");
    expect(output).toContain("#EXT-X-VERSION:3");
    expect(output).not.toContain("\nseg1.ts\n");
  });

  it("no toca atributos con protocolos no http", () => {
    const input = '#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXT-X-SESSION-DATA:DATA-ID="x",URI="data:text/plain,hola"';
    const output = rewritePlaylist(input, BASE, wrap);
    expect(output).toContain('URI="data:text/plain,hola"');
  });
});

describe("looksLikePlaylist", () => {
  it("detecta el encabezado", () => {
    expect(looksLikePlaylist("#EXTM3U\n#EXTINF:1,\n")).toBe(true);
    expect(looksLikePlaylist("\uFEFF#EXTM3U")).toBe(true);
    expect(looksLikePlaylist("<!doctype html>")).toBe(false);
  });
});
