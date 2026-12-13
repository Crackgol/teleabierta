import { describe, expect, it } from "vitest";

import { cleanName, entriesToChannels, parseM3U } from "../src/lib/m3u";

const BOM_CRLF = [
  "\uFEFF#EXTM3U",
  '#EXTINF:-1 tvg-id="BoliviaTV.bo@SD" tvg-name="Bolivia TV" tvg-logo="https://cdn.example/logo.png" group-title="General",Bolivia TV (1080p)',
  "http://example.com/bolivia/index.m3u8",
  '#EXTINF:-1 tvg-id="News.bo@SD" group-title="News, Live",Noticias, "en vivo"',
  "https://example.com/news.m3u8",
  '#EXTINF:-1 tvg-id="SinUrl.bo@SD",Canal sin URL',
  '#EXTINF:-1 tvg-id="Ftp.bo@SD",Canal ftp',
  "ftp://example.com/x",
  "",
].join("\r\n");

describe("parseM3U", () => {
  it("tolera BOM, CRLF y comas dentro de comillas", () => {
    const entries = parseM3U(BOM_CRLF);
    expect(entries).toHaveLength(3);
    expect(entries[0].name).toBe("Bolivia TV (1080p)");
    expect(entries[0].attrs["tvg-id"]).toBe("BoliviaTV.bo@SD");
    expect(entries[1].name).toBe('Noticias, "en vivo"');
    expect(entries[1].group).toBe("News, Live");
    expect(entries[2].url).toBe("ftp://example.com/x");
  });

  it("aplica #EXTGRP cuando no hay group-title", () => {
    const entries = parseM3U(
      ["#EXTM3U", "#EXTINF:-1 tvg-id=x,Canal", "#EXTGRP:Cultura", "https://example.com/a.m3u8"].join("\n"),
    );
    expect(entries[0].group).toBe("Cultura");
  });
});

describe("cleanName", () => {
  it("quita resolución y etiquetas", () => {
    expect(cleanName("Canal 7 (720p)")).toBe("Canal 7");
    expect(cleanName("Canal 7 (1080p) [Not 24/7]")).toBe("Canal 7");
    expect(cleanName("  TV   Sur  ")).toBe("TV Sur");
  });
});

describe("entriesToChannels", () => {
  it("descarta URLs no http, normaliza y deduplica", () => {
    const channels = entriesToChannels(parseM3U(BOM_CRLF), "bo");

    expect(channels).toHaveLength(2);
    expect(channels[0]).toMatchObject({
      name: "Bolivia TV",
      url: "http://example.com/bolivia/index.m3u8",
      group: "general",
      country: "bo",
      quality: "1080p",
      logo: "https://cdn.example/logo.png",
      origin: "iptv-org",
    });
    expect(channels[1].group).toBe("news");
    expect(channels[1].quality).toBeUndefined();
  });

  it("elimina duplicados por id y por URL", () => {
    const text = [
      "#EXTM3U",
      '#EXTINF:-1 tvg-id="Same.bo@SD",Uno',
      "https://example.com/a.m3u8",
      '#EXTINF:-1 tvg-id="Same.bo@SD" group-title="News",Dos',
      "https://example.com/b.m3u8",
      '#EXTINF:-1 tvg-id="Otro.bo@SD",Tres',
      "https://example.com/a.m3u8",
    ].join("\n");

    const channels = entriesToChannels(parseM3U(text), "bo");
    expect(channels).toHaveLength(1);
    expect(channels[0].name).toBe("Uno");
  });

  it("descarta canales de pago y contenido adulto", () => {
    const text = [
      "#EXTM3U",
      '#EXTINF:-1 tvg-id="Ae.bo@SD",A&E',
      "https://example.com/ae.m3u8",
      '#EXTINF:-1 tvg-id="Discovery.bo@SD",Discovery Kids',
      "https://example.com/discovery.m3u8",
      '#EXTINF:-1 tvg-id="Espn.bo@SD",ESPN 2',
      "https://example.com/espn.m3u8",
      '#EXTINF:-1 tvg-id="Playboy.bo@SD",Playboy TV',
      "https://example.com/playboy.m3u8",
      '#EXTINF:-1 tvg-id="Adulto.bo@SD" group-title="XXX",Canal adulto',
      "https://example.com/adulto.m3u8",
      '#EXTINF:-1 tvg-id="BoliviaTV.bo@SD",Bolivia TV',
      "https://example.com/bolivia.m3u8",
      '#EXTINF:-1 tvg-id="Telefe.ar@SD",Telefe',
      "https://example.com/telefe.m3u8",
      '#EXTINF:-1 tvg-id="Telemundo.us@SD",Telemundo',
      "https://example.com/telemundo.m3u8",
    ].join("\n");

    const names = entriesToChannels(parseM3U(text), "bo").map((c) => c.name);
    expect(names).toEqual(["Bolivia TV", "Telefe", "Telemundo"]);
  });
});
