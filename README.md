<div align="center">

![Rishify Now Playing Animated Studio Deck](./docs/assets/hero-player.svg)

<br/>

[![Phase](https://img.shields.io/badge/PASSED-Phases_0--11_Complete-1ed760?style=for-the-badge&logo=cloudflareworkers&logoColor=black)](./plan.md)
[![Runtime](https://img.shields.io/badge/EDGE-Cloudflare_Workers_%2B_Hono-0a0a0a?style=for-the-badge&logo=cloudflare&logoColor=1ed760)](./worker/src/index.ts)
[![Client](https://img.shields.io/badge/PWA-React_19_%2B_Web_Audio-0a0a0a?style=for-the-badge&logo=react&logoColor=1ed760)](./web/src/App.tsx)
[![Cost](https://img.shields.io/badge/INFRA_COST-%240%2Fmo-10b981?style=for-the-badge)](./wrangler.toml)

*Drop the needle. Zero ads, unlimited skips, full Web Audio DSP, offline vault — served from a single `*.workers.dev` edge node.*

</div>

---

![Waveform Divider](./docs/assets/waveform-divider.svg)

## 🎛️ Signal Chain — How the Sound Moves

> **No iframes. No Spotify catalog mismatch. No client-side YouTube calls.**
> Every search, resolve, and byte-range stream flows cleanly through one same-origin Cloudflare Worker.

![Rishify Signal Pipeline Architecture](./docs/assets/signal-pipeline.svg)

```text
User searches track
   └─▶ Worker (/api/search) ──▶ Normalized DTOs (title, artist, artwork, duration)
User hits Play
   └─▶ Worker (/api/resolve) ─▶ Ordered client & format fallback chain (251 → 140 → 250 → 139)
   └─▶ Signed opaque token ───▶ /api/stream?t=<base64url.hmac>
<audio> A/B dual elements
   └─▶ HTTP 206 Partial Content ─▶ MediaElementSource → preGain → 10-Band EQ → Compressor → outGain
```

---

![Waveform Divider](./docs/assets/waveform-divider.svg)

## 💿 Album Tracklist (Build Phases)

| Track | Phase | Liner Notes | Status |
| :---: | :--- | :--- | :---: |
| `00` | **Phase 0 — Scaffold** | Hono Worker, Bearer passphrase gate, dark `#0a0a0a` Vite + React 19 shell, `/api/health` | `✓ DONE` |
| `01` | **Phase 1 — Resolve + Stream** | `🚧 HARD GATE` HMAC-signed URLs, `206` Range proxy, format chains, client rotation | `✓ PASSED` |
| `02` | **Phase 2 — Player** | Singleton A/B audio engine, seek/volume sliders, MediaSession lockscreen, auto-recover | `✓ PASSED` |
| `03` | **Phase 3 — Search + Home** | 250ms debounced search, tabs, trending shelves, virtualized rows (`>100`) | `✓ PASSED` |
| `04` | **Phase 4 — Library** | Dexie IndexedDB playlists, favorites, recents, queue reorder, track snapshots | `✓ PASSED` |
| `05` | **Phase 5 — Offline** | 8GB LRU blob vault, `navigator.storage.persist()`, resumable Range downloads | `✓ PASSED` |
| `06` | **Phase 6 — Premium DSP** | 10-band EQ + presets, 0–12s crossfade, gapless swap, RMS normalization, pitch-safe speed, sleep timer, output routing | `✓ PASSED` |
| `07` | **Phase 7 — Discovery** | `/api/radio` autoplay, "Made for You" mix, LRCLIB synced lyrics, stats, local scrobble log + optional Last.fm | `✓ PASSED` |
| `08` | **Phase 8 — PWA** | Manifest, Workbox offline shell, install prompt, mobile safe-area bottom nav, install banner placement | `✓ PASSED` |
| `09` | **Phase 9 — Video Mode** | Own `<video>`, muxed chain, SponsorBlock auto-skip, PiP, fullscreen, Audio-Only downgrade | `✓ PASSED` |
| `10` | **Phase 10 — Ops** | 15-min scheduled canary, KV client health telemetry, stale-client banner, health diagnostics | `✓ PASSED` |
| `11` | **Phase 11 — Companion & Personalization** | Rishi companion, command palette, themes/theme studio, settings, YouTube playlist import | `✓ PASSED` |

---

![Waveform Divider](./docs/assets/waveform-divider.svg)

## 🎚️ Side A vs. Side B (Hard Rules)

<table>
<tr>
<td width="50%" valign="top">

### 🟢 Side A — Studio Guarantees
- **One singleton audio engine** at module scope — never inside a React component.
- **Same-origin Worker proxy** for all YouTube/Innertube traffic (`youtube.com` & `googlevideo.com` never touched by browser).
- **Mandatory `206 Partial Content`** with `Content-Range` so seeking & resumable offline downloads never stall.
- **HMAC-SHA256 signed, short-lived stream tokens** (`401` on tamper, `410` on expiry).
- **Graceful degradation chain** (`tv` → `android_vr` → `web_music` → `web_safari`), never an infinite spinner.

</td>
<td width="50%" valign="top">

### 🔴 Side B — Strict Bans
- ❌ **No YouTube IFrame API** (ads, cross-origin, zero DSP control).
- ❌ **No Howler.js** (buffers whole files or blocks Web Audio graph).
- ❌ **No `music.youtube.com` HTML scraping** or `ytInitialData` regex hacks.
- ❌ **No hardcoded itags, visitor data, or secrets** in the client bundle.
- ❌ **No database server or multi-user signup** — local Dexie + one shared passphrase.

</td>
</tr>
</table>

---

![Waveform Divider](./docs/assets/waveform-divider.svg)

## 🚀 Soundcheck (Local Dev & Deploy)

### 1. Install & Configure Secrets

```bash
npm install
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars` (gitignored) with your local dev secrets:

```ini
APP_PASSPHRASE=your-local-passphrase
SIGNING_KEY=your-32-plus-char-hmac-secret
# Optional: enable 256kbps Opus & age-restricted playback
YT_OAUTH=...
PO_TOKEN=...
```

### 2. Spin Up the Deck

```bash
# Build the React SPA and launch the Cloudflare Worker locally on :8787
npm run dev:worker
```

Or run Vite HMR (`:5173`, proxying `/api/*` → `:8787`) alongside `wrangler dev`:

```bash
# Terminal 1
npm run dev
# Terminal 2
npm run dev:web
```

### 3. Deploy to `*.workers.dev`

```bash
npx wrangler login
npx wrangler secret put APP_PASSPHRASE
npx wrangler secret put SIGNING_KEY
npx wrangler secret put YT_OAUTH     # optional
npx wrangler secret put PO_TOKEN     # optional
npm run deploy
```

`npm run deploy` builds `web/dist` and deploys one Worker with static assets + `/api/*`.
Wrangler prints the public URL (`https://rishify.<your-subdomain>.workers.dev`).
Verify it with `curl https://rishify.<your-subdomain>.workers.dev/api/health`.

### 4. Sharing, Custom Domain & Multi-User Reality

- **Share the URL + passphrase:** Anyone you give the Worker URL and `APP_PASSPHRASE` can open the app and unlock it. Treat the passphrase as the only door key — there is no signup, roles, or per-user login.
- **Custom domain:** Add a route/domain in Cloudflare (`wrangler.toml` `routes` or Dashboard → Workers → Settings → Domains & Routes) if you do not want to share a `*.workers.dev` hostname.
- **Per-browser data:** Playlists, favorites, recents, stats, settings, and offline downloads live in that browser's IndexedDB/localStorage. They do **not** sync between devices or between people; two people using the same passphrase each get their own local library but share the Worker and upstream YouTube quota. The YouTube playlist import endpoint is the exception that reads a public playlist server-side.
- **Concurrency:** A handful of simultaneous listeners (roughly ≤3 is the intended personal-use envelope) is fine, but there is no per-user isolation, rate limit, or quota. A heavy user can exhaust shared Worker/YouTube limits for everyone. Rotating `APP_PASSPHRASE` logs every browser out (next request returns `401`). True multi-user accounts would need a separate auth + per-user storage/rate-limit design.
- **Offline cap:** The default vault cap is **8 GiB** with presets from `2 MB` to `8 GB`. For phones or shared laptops, **500 MB–2 GB** is a practical default; use `5 MB` only for quick offline tests. Downloaded audio is stored per browser and never uploaded to the Worker.
- **Caveats:** This is a personal-use YouTube/Innertube front end, not an official YouTube client; availability, rate limits, and upstream client changes can interrupt playback. Keep usage personal, do not re-host or bulk-download catalogs, and expect occasional `403/410` recovery or `unavailable` tracks. Fullscreen, PWA install, and lockscreen controls depend on the browser/device; headless Chrome cannot grant fullscreen and was only used for emulated mobile checks.

---

## 🔐 Worker Environment & Secrets

| Secret / Binding | Required | Purpose |
| :--- | :---: | :--- |
| `APP_PASSPHRASE` | Yes | Shared bearer passphrase verified via constant-time compare |
| `SIGNING_KEY` | Yes | HMAC-SHA256 key used to sign/verify `/api/stream?t=...` tokens |
| `YT_OAUTH` | Optional | Enables YouTube Premium 256kbps Opus (`774`/`141`) & age-restricted tracks |
| `PO_TOKEN` | Optional | Proof-of-origin token if upstream Innertube clients require it |
| `ASSETS` | Auto | Serves the built Vite SPA with `single-page-application` fallback |
| `CLIENT_HEALTH` | Phase 10 | KV namespace for client rotation success metrics & canary status |

---

<div align="center">

![Rishify Cassette Tape Footer](./docs/assets/vinyl-footer.svg)

</div>
