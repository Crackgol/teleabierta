<p align="center">
  <img src="public/icons/icon-192.png" width="96" height="96" alt="TeleAbierta" />
</p>

<h1 align="center">TeleAbierta</h1>

<p align="center">
  <strong>TV abierta en vivo en tu celular o laptop.</strong><br />
  PWA + proxy HLS · sin cuentas · sin publicidad · código abierto
</p>

<p align="center">
  <a href="https://crackgol.github.io/teleabierta/"><img alt="Abrir la app" src="https://img.shields.io/badge/abrir-app-ff5a3c?style=for-the-badge" /></a>
  <a href="https://github.com/Crackgol/teleabierta/actions/workflows/deploy.yml"><img alt="Deploy" src="https://github.com/Crackgol/teleabierta/actions/workflows/deploy.yml/badge.svg" /></a>
  <img alt="Licencia MIT" src="https://img.shields.io/badge/licencia-MIT-ffb02e" />
</p>

---

TeleAbierta es una aplicación web instalable que reproduce **canales de televisión de señal abierta** de Bolivia y Latinoamérica (más España y Brasil) directamente en el navegador. No hay servidores de video propios: la app indexa listas públicas de [iptv-org](https://github.com/iptv-org/iptv) y reproduce los enlaces HLS con [hls.js](https://github.com/video-dev/hls.js). Las señales de TV de pago y los contenidos para adultos que a veces se cuelan en esas listas se descartan automáticamente.

## Características

- 📺 **Catálogo en vivo** de Bolivia, Argentina, Chile, Colombia, México, Perú, Ecuador, Paraguay, Uruguay, Venezuela, España y Brasil.
- 📱 **PWA instalable**: se agrega a la pantalla de inicio del celular y funciona como app.
- 🔎 Búsqueda sin acentos, filtros por país y categoría, favoritos y enlaces compartibles.
- 🎚️ Reproductor con HLS nativo en iOS y hls.js en el resto, reintento automático, **cambio de señal si la principal falla** y opción de **abrir en VLC**.
- 🇧🇴 **Bolivia primero**: Unitel, Bolivisión, Bolivia TV, ATB, Red Uno, Cadena A y Abya Yala aparecen al inicio, con señales alternativas ya cargadas.
- 🛡️ **Proxy propio** incluido (Node y Cloudflare Worker) para los canales `http://` o sin CORS, con protección SSRF.
- ⚡ **Carga rápida**: el shell pesa ~11 kB gzip; hls.js se carga solo al abrir un canal.
- ♿ Interfaz accesible, responsive y con modo de movimiento reducido.

## Inicio rápido

Requisitos: **Node.js 20.19+** (probado con Node 24).

```bash
git clone https://github.com/Crackgol/teleabierta.git
cd teleabierta
npm install
npm run build
npm start
```

Abre <http://localhost:8080>. La consola te muestra también la dirección para el celular:

```
  Local:   http://localhost:8080
  Celular: http://192.168.1.42:8080  (misma red Wi-Fi)
  Proxy:   http://localhost:8080/proxy?url=...
```

En este modo la app y el proxy viven en el mismo origen, así que TeleAbierta **detecta el proxy automáticamente** y casi todos los canales funcionan, incluidos los que usan `http://`.

> Para desarrollo con recarga en caliente: `npm run proxy` en una terminal y `npm run dev` en otra (Vite reenvía `/proxy` al puerto 8787).

## Ver en el celular sin cuenta (túnel temporal)

Si no quieres desplegar nada, este comando compila, levanta la app con su proxy y abre un túnel HTTPS de Cloudflare:

```bash
npm run public
```

Al cabo de unos segundos imprime una URL como `https://algo-algo-algo.trycloudflare.com`. Ábrela en el celular (o compártela) y **no tienes que configurar Ajustes**: la app y el proxy comparten origen, así que los canales `http://` de Bolivia se ven sin contenido mixto.

- El enlace vive solo mientras la terminal siga abierta.
- Si aparece `429 Tunnelstore request failed`, Cloudflare limitó los túneles temporales de esa red; espera unos minutos o usa el Worker.
- El binario se guarda en `.cache/` (ignorado por git).


## Publicar en GitHub Pages

El repositorio ya incluye el workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). Solo hay que habilitar Pages una vez:

1. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Haz push a `main`. El workflow corre tests, typecheck, build y publica.
3. La app queda en **https://crackgol.github.io/teleabierta/**.

GitHub Pages sirve por HTTPS, y ahí aparece el detalle importante: el navegador **bloquea los streams `http://`** (contenido mixto) y muchos canales públicos usan HTTP. Para esos casos necesitas el proxy.

## Proxy

### Opción A — Cloudflare Worker (gratis, recomendado)

El Worker actúa como intermediario HTTPS: descarga el playlist, reescribe sus URLs y sirve también los segmentos.

<p>
  <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/Crackgol/teleabierta"><img alt="Deploy to Cloudflare" src="https://deploy.workers.cloudflare.com/button" /></a>
</p>

El botón crea el Worker en tu cuenta con un clic (pide iniciar sesión en Cloudflare). También puedes hacerlo por consola:

```bash
npm run worker:build          # genera worker/index.js autocontenido
npx wrangler login
npx wrangler deploy
```

Wrangler imprime una URL como `https://teleabierta-proxy.tu-usuario.workers.dev`.


**Sin instalar nada:** en el panel de Cloudflare crea un Worker, pega el contenido de [`worker/index.js`](worker/index.js) y pulsa *Deploy*. Luego abre **Ajustes** en la app y pega la URL del Worker.

El plan gratuito incluye 100 000 peticiones/día. Como cada segmento HLS es una petición, alcanza para muchas horas de reproducción personal.

Para fijar el proxy por defecto en el build de Pages, define la variable del repositorio **`PROXY_URL`** (Settings → Secrets and variables → Actions → Variables) con la URL del Worker. También puedes pegar la URL manualmente en **Ajustes**.

### Opción B — servidor propio

```bash
npm run build
npm start -- --port 8080
```

| Opción | Efecto |
| --- | --- |
| `--allow-private` | Permite proxificar IPs de tu red local (decodificadores, tuners). Desactivado por defecto. |
| `ALLOWED_HOSTS=a.com,b.com` | Lista blanca de hosts permitidos. |
| `PORT` / `HOST` | Puerto y dirección de escucha. |

Con Docker:

```bash
docker build -t teleabierta .
docker run --rm -p 8080:8080 teleabierta
```

### Cómo funciona el proxy

```
Navegador ──► /proxy?url=https://emisora/playlist.m3u8
                 │
                 ├─ valida http(s) + bloquea IPs privadas (SSRF)
                 ├─ descarga el playlist
                 ├─ reescribe segmentos, claves (#EXT-X-KEY) y variantes
                 └─ devuelve todo con CORS
```

El código compartido del reescritor está en [`shared/playlist.mjs`](shared/playlist.mjs) y se usa tanto en Node como en el Worker. `worker/index.js` es un archivo generado: no lo edites a mano, ejecuta `npm run worker:build`.

Algunos emisores exigen que la petición venga de su propio sitio. El proxy ya firma automáticamente las peticiones a `stream.atb.com.bo` con `Origin`/`Referer` de `https://www.atb.com.bo/`, así que ATB funciona aunque el navegador no envíe esas cabeceras.

## Canales

- El catálogo se descarga en vivo desde `https://iptv-org.github.io/iptv/countries/<país>.m3u`.
- Se guarda en **Cache API durante 3 horas** y se usa la copia guardada si la red falla.
- Si es la primera visita y no hay red, se muestra un catálogo mínimo incluido en [`public/data/fallback.json`](public/data/fallback.json).
- Los canales se deduplican por `tvg-id` y por URL, y se limpian nombres tipo `(720p)` o `[Not 24/7]`.

### Señales de Bolivia

Los 7 canales bolivianos principales están curados en `public/data/fallback.json` y se muestran primero. Cada uno puede tener una lista `altUrls`: si la señal principal tarda, falla o no entrega video, el reproductor prueba la siguiente (directo y, si hay proxy, también a través de él).

| Canal | Señal principal | Alternativas |
| --- | --- | --- |
| Unitel | `https://mdstrm.com/live-stream-playlist/…` (oficial, H.264) | panel `1909`, `1910`, `1913` |
| Bolivisión | `http://static-190-181-61-93.acelerate.net:8000/play/a00j/index.m3u8` | — |
| Bolivia TV | `http://static-190-181-61-93.acelerate.net:8000/play/a001/index.m3u8` | — |
| ATB | `https://stream.atb.com.bo/live/daniel/index.m3u8` | espejo HTTP |
| Red Uno | `https://tv.centaurychile.com/...` | `a002`, `a003`, `a2h3` |
| Cadena A | `https://5fe2654d6127d.streamlock.net/cadenaa/videocadenaa/playlist.m3u8` | `a00k` |
| Abya Yala | `http://static-190-181-61-93.acelerate.net:8000/play/a00m/index.m3u8` | — |

El panel boliviano (`190.181.61.93`) rechaza las peticiones que llegan por la IP directa, pero acepta el nombre `static-190-181-61-93.acelerate.net`, que es el que usa la app. Por eso el proxy del Worker sí puede con esos canales. Si el emisor cambia la IP, hay que actualizar el nombre.

Como los espejos bolivianos emiten en **H.265/HEVC**, algunos navegadores de escritorio (Chrome/Firefox en Linux o Windows sin soporte HEVC) reproducen solo el audio. La app lo detecta y avisa; en celulares y en Safari suele verse normalmente.


Para refrescar un país, toca de nuevo su chip cuando el estado muestre un error. Los enlaces compartidos (`#ver=…`) incluyen el canal completo, así que también puedes abrir cualquier otro stream HLS compatible.

## Privacidad

- No hay analytics, cuentas ni cookies de terceros.
- Favoritos, país y proxy se guardan en `localStorage` del dispositivo.
- Los logos y los streams se piden directamente a sus emisores (o a tu proxy).
- El proxy no registra tráfico; solo reenvía.

## Estructura

```
.
├── index.html                  Shell de la app
├── src/
│   ├── main.ts                 Estado, render y eventos
│   ├── style.css               Diseño (dark, responsive)
│   ├── lib/
│   │   ├── channels.ts         Catálogo, caché y fallback
│   │   ├── countries.ts        Países y detección por idioma
│   │   ├── featured.ts         Bolivia primero y señales alternativas
│   │   ├── m3u.ts              Parser M3U tolerante
│   │   ├── player.ts           Reproductor HLS con reintentos
│   │   ├── proxy.ts            URLs y prueba de proxy
│   │   ├── share.ts            Enlaces #ver=
│   │   ├── storage.ts          localStorage seguro
│   │   └── text.ts             Búsqueda, slugs y etiquetas
│   └── ui/                     (reservado para componentes)
├── server/                     Proxy Node + servidor estático
├── shared/playlist.mjs         Reescritor HLS compartido
├── worker/                     Worker de Cloudflare (+ generado)
├── public/                     Manifest, service worker, iconos, fallback
├── test/                       Pruebas con Vitest
└── .github/workflows/          CI + deploy a Pages
```

## Desarrollo

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Vite en modo desarrollo |
| `npm run build` | Compila a `dist/` |
| `npm start` | Sirve `dist/` + proxy en el puerto 8080 |
| `npm run public` | Servidor + túnel HTTPS temporal (para el celular) |
| `npm run proxy` | Solo proxy, en el puerto 8787 |
| `npm test` | Pruebas (parser, reescritor, proxy, enlaces) |
| `npm run typecheck` | TypeScript estricto |
| `npm run worker:build` | Regenera `worker/index.js` |
| `npm run icons` | Regenera los PNG desde `scripts/make-icons.py` |

## Problemas comunes

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| «No se pudo conectar con el canal» | El stream murió o bloquea tu red | Prueba otro canal; el catálogo de iptv-org cambia a diario |
| El canal no arranca solo en Pages | Es `http://` y hay contenido mixto | Configura el proxy |
| «No se pudo cargar el catálogo» | iptv-org no responde o estás sin red | Revisa la conexión; se usa la copia en caché |
| Funciona en la laptop pero no en el celular | No están en la misma Wi-Fi | Usa la IP LAN que imprime `npm start` |
| El video se abre sin sonido | Autoplay silenciado por el navegador | Pulsa **Activar sonido** |
| «Proxy: No respondió» | URL incorrecta o Worker caído | Abre `https://tu-worker/health` en el navegador |
| «Se escucha pero no se ve» | El canal emite en H.265/HEVC y ese navegador no lo decodifica | Míralo en el celular o en Safari; la app prueba otra señal si no hay video |
| `npm run public` falla con 429 | Cloudflare limitó los túneles temporales | Espera unos minutos o despliega el Worker |
| Un canal se ve solo en su país | Bloqueo geográfico del emisor | No hay solución desde la app |

## Aviso legal

TeleAbierta **no aloja, graba ni retransmite** señales. Solo enlaza listas públicas mantenidas por terceros (iptv-org) y reproduce los enlaces que esas listas exponen. La disponibilidad, los derechos y la legalidad de cada emisión dependen del emisor y de tu país.

Usa la app para ver **canales de señal abierta** y respeta las normas de tu jurisdicción. Si eres titular de derechos y un enlace te perjudica, abre un issue y se eliminará del catálogo local.

## Licencia

[MIT](LICENSE) © 2026 Crackgol
