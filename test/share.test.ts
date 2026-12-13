import { describe, expect, it } from "vitest";

import type { Channel } from "../src/types";
import { decodeChannel, encodeChannel } from "../src/lib/share";

const channel: Channel = {
  id: "boliviatv-bo-sd",
  name: "Bolivia TV",
  url: "http://emisora.bo/vivo/index.m3u8?token=1",
  logo: "https://cdn.example/logo.png",
  group: "general",
  country: "bo",
  quality: "1080p",
  origin: "iptv-org",
};

describe("enlaces compartidos", () => {
  it("hace ida y vuelta sin perder datos", () => {
    const encoded = encodeChannel(channel);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);

    const decoded = decodeChannel(encoded);
    expect(decoded).toMatchObject({
      name: channel.name,
      url: channel.url,
      logo: channel.logo,
      group: "general",
      country: "bo",
      quality: "1080p",
    });
  });

  it("soporta nombres con acentos y emojis", () => {
    const special: Channel = { ...channel, name: "Señal Ñandú 📺" };
    expect(decodeChannel(encodeChannel(special))?.name).toBe(special.name);
  });

  it("rechaza enlaces corruptos o peligrosos", () => {
    expect(decodeChannel("no-base64-%%%")).toBeNull();
    expect(decodeChannel(btoa(JSON.stringify({ n: "x", u: "javascript:alert(1)" })))).toBeNull();
    expect(decodeChannel(btoa(JSON.stringify({ n: "x", u: "file:///etc/passwd" })))).toBeNull();
  });
});
