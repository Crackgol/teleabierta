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
- 🎚️ Reproductor con HLS nativo en iOS y hls.js en el resto, reintento automático y opción de **abrir en VLC**.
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

## Publicar en GitHub Pages

El repositorio ya incluye el workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). Solo hay que habilitar Pages una vez:

1. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Haz push a `main`. El workflow corre tests, typecheck, build y publica.
3. La app queda en **https://crackgol.github.io/teleabierta/**.

GitHub Pages sirve por HTTPS, y ahí aparece el detalle importante: el navegador **bloquea los streams `http://`** (contenido mixto) y muchos canales públicos usan HTTP. Para esos casos necesitas el proxy.

## Proxy

### Opción A — Cloudflare Worker (gratis, recomendado)

El Worker actúa como intermediario HTTPS: descarga el playlist, reescribe sus URLs y sirve también los segmentos.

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

## Canales

- El catálogo se descarga en vivo desde `https://iptv-org.github.io/iptv/countries/<país>.m3u`.
- Se guarda en **Cache API durante 3 horas** y se usa la copia guardada si la red falla.
- Si es la primera visita y no hay red, se muestra un catálogo mínimo incluido en [`public/data/fallback.json`](public/data/fallback.json).
- Los canales se deduplican por `tvg-id` y por URL, y se limpian nombres tipo `(720p)` o `[Not 24/7]`.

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
| Un canal se ve solo en su país | Bloqueo geográfico del emisor | No hay solución desde la app |

## Aviso legal

TeleAbierta **no aloja, graba ni retransmite** señales. Solo enlaza listas públicas mantenidas por terceros (iptv-org) y reproduce los enlaces que esas listas exponen. La disponibilidad, los derechos y la legalidad de cada emisión dependen del emisor y de tu país.

Usa la app para ver **canales de señal abierta** y respeta las normas de tu jurisdicción. Si eres titular de derechos y un enlace te perjudica, abre un issue y se eliminará del catálogo local.

## Licencia

[MIT](LICENSE) © 2026 Crackgol
