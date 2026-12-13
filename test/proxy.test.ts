import { describe, expect, it } from "vitest";

import { proxify, normalizeProxy } from "../src/lib/proxy";

describe("normalizeProxy", () => {
  it("acepta dominios sin esquema y normaliza barras", () => {
    expect(normalizeProxy("mi-proxy.workers.dev")).toBe("https://mi-proxy.workers.dev");
    expect(normalizeProxy("https://proxy.example.com/")).toBe("https://proxy.example.com");
    expect(normalizeProxy("  https://proxy.example.com/base/  ")).toBe("https://proxy.example.com/base");
  });

  it("rechaza valores inválidos", () => {
    expect(normalizeProxy("")).toBe("");
    expect(normalizeProxy("ftp://proxy.example.com")).toBe("");
    expect(normalizeProxy("no es una url")).toBe("");
  });

  it("admite plantillas {url}", () => {
    expect(normalizeProxy("https://proxy.example.com/?u={url}")).toBe("https://proxy.example.com/?u={url}");
    expect(normalizeProxy("proxy.example.com/?u={url}")).toBe("");
  });
});

describe("proxify", () => {
  it("construye la ruta /proxy?url=", () => {
    expect(proxify("http://emisora.bo/vivo.m3u8", "https://p.example.com")).toBe(
      "https://p.example.com/proxy?url=http%3A%2F%2Femisora.bo%2Fvivo.m3u8",
    );
  });

  it("usa plantillas cuando existen", () => {
    expect(proxify("https://e.com/a.m3u8", "https://p.example.com/?u={url}")).toBe(
      "https://p.example.com/?u=https%3A%2F%2Fe.com%2Fa.m3u8",
    );
  });

  it("sin proxy deja la URL intacta", () => {
    expect(proxify("https://e.com/a.m3u8", "")).toBe("https://e.com/a.m3u8");
  });
});

describe("originForHost", () => {
  it("firma las peticiones de ATB como su propio sitio", async () => {
    const { originForHost } = await import("../server/proxy.mjs");
    expect(originForHost("stream.atb.com.bo")).toBe("https://www.atb.com.bo/");
    expect(originForHost("STREAM.ATB.COM.BO")).toBe("https://www.atb.com.bo/");
    expect(originForHost("ejemplo.com")).toBe("");
  });
});

describe("proxyBase terminado en /proxy", () => {
  it("no duplica la ruta", () => {
    expect(proxify("http://emisora.bo/vivo.m3u8", "https://p.example.com/proxy")).toBe(
      "https://p.example.com/proxy?url=http%3A%2F%2Femisora.bo%2Fvivo.m3u8",
    );
    expect(proxify("http://emisora.bo/vivo.m3u8", "https://p.example.com/proxy/")).toBe(
      "https://p.example.com/proxy?url=http%3A%2F%2Femisora.bo%2Fvivo.m3u8",
    );
  });
});
