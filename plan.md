# plan.md — Personal Music Streaming App (YT-backed, Spotify-parity)

> Hand this file to the coding agent verbatim. Execute phases in order.
> **Do not start a phase until the previous phase's acceptance criteria pass.**
> Phase 1 is a hard gate.

---

## 1. Objective

Build a **single-user personal** music app that gives the full Spotify-Premium feature surface (ad-free, unlimited skips, any-order playback, high bitrate, offline, crossfade, gapless, EQ, normalization, radio, lyrics, stats, sleep timer) with a **YouTube / YouTube Music catalog**, at **zero infrastructure cost**, with **no app-store publishing**.

Users search any track → app resolves audio → app plays it. No ads exist in the pipeline. No scraping of ytmusic HTML. No DRM circumvention beyond extracting public progressive/adaptive streams.

## 2. Assumptions (confirmable, defaults locked)

| # | Assumption | Default |
|---|---|---|
| A1 | Client form factor | Installable PWA (Android + desktop). Native Expo is out of scope for v1. |
| A2 | Backend | Single Cloudflare Worker, free tier. Serves both static assets and API, same-origin. |
| A3 | Account | Optional YouTube OAuth (Bearer) in a Worker secret. **Default OFF**; on = 256kbps opus + age-restricted. |
| A4 | Scope | Audio-only in phases 1–8. Video mode is phase 9. |
| A5 | Auth | One shared bearer passphrase in localStorage → Worker validates against a secret. |
| A6 | Multi-user | ≤3 concurrent users tolerated; per-user tokens if that breaks. |

If any assumption is wrong, stop and ask before coding.

## 3. Hard architecture rules

1. **One audio engine, module-scoped.** Never inside a React component. Components subscribe; they never construct players.
2. **All YouTube calls go through the Worker.** Client never talks to `youtube.com`, `googlevideo.com`, or `youtubei` directly.
3. **No iframe. Ever.** Own `<audio>` / `<video>` elements only.
4. **No format hardcoding.** Every resolve goes through an ordered fallback chain.
5. **Secrets never reach the client.** PO token, OAuth token, cookies, HMAC key all live in Worker env.
6. **Stream URLs are signed and short-lived.** Client receives an opaque token, not a googlevideo URL.
7. **Range requests are mandatory.** `/stream` must return `206` with `Content-Range` or seeking is dead.
8. **Everything degrades.** Resolve failure → retry → alternate client → alternate format → re-resolve / fallback source via Worker → skip with `unavailable` flag. Never a dead-end spinner.

## 4. DO NOT

- ❌ Use the Spotify Web API for the catalog (no audio, forces ISRC matching).
- ❌ Use the YouTube IFrame Player API (ads, cross-origin, no control).
- ❌ Scrape `music.youtube.com` HTML or use `ytInitialData` parsing.
- ❌ Hardcode itags, visitor data, or PO tokens.
- ❌ Put cookies in `document.cookie` or localStorage.
- ❌ Use `ytdl-core` / `@distube/ytdl-core` as primary (dies monthly).
- ❌ Use Howler.js (its Web Audio mode buffers whole files; its HTML5 mode blocks the Web Audio graph). Use raw `HTMLAudioElement` + `AudioContext`.
- ❌ Add a database server. Playlists are local.
- ❌ Build a login/signup system. One passphrase.
- ❌ Publish to any store.

## 5. Stack

**Worker:** TypeScript, Hono router, `youtubei.js` (Innertube, with `nodejs_compat` flag and Worker-compatible fetch/Platform shim). `caches.default` for search/resolve metadata TTL caching. Workers KV for client health/telemetry logs (Phase 10) and optional canary state. HMAC-SHA256 URL signing via WebCrypto. Secrets: `APP_PASSPHRASE`, `SIGNING_KEY`, `PO_TOKEN` (optional), `YT_OAUTH` (optional).

**Client:** Vite + React 19 + TypeScript + React Router + Tailwind + shadcn/ui. Zustand (state), Dexie (IndexedDB: playlists, favorites, recents, offline blobs, stats). Workbox service worker. Raw Web Audio graph.

**Deploy:** `wrangler deploy` — one Worker, `[assets]` binding (same-origin SPA + `/api/*`), KV namespace binding, cron trigger (Phase 10), custom domain or `*.workers.dev`. No CI.

## 6. Repo structure

```
package.json                 # workspace root scripts (dev, build, deploy, typecheck)
wrangler.toml                # Worker config, [assets], KV binding, nodejs_compat, cron
worker/
  tsconfig.json
  src/index.ts               # Hono app, auth middleware, route mount, scheduled handler
  src/routes/search.ts       # GET /api/search
  src/routes/suggest.ts      # GET /api/suggest
  src/routes/resolve.ts      # POST /api/resolve
  src/routes/stream.ts       # GET /api/stream  (Range proxy)
  src/routes/radio.ts        # GET /api/radio
  src/routes/lyrics.ts       # GET /api/lyrics  (LRCLIB passthrough)
  src/routes/health.ts       # GET /api/health
  src/yt/clients.ts          # client rotation order + capability table
  src/yt/formats.ts          # format selection chains
  src/yt/normalize.ts        # DTO mapping
  src/yt/decode.ts           # signature/PO token handling
  src/lib/sign.ts            # HMAC sign/verify (payload includes url + exp)
  src/lib/range.ts           # Range header parse/build + 416 validation
  src/lib/cache.ts           # TTL cache wrapper
  src/lib/errors.ts          # typed error -> status map
  src/lib/canary.ts          # scheduled health probe
web/
  package.json
  tsconfig.json
  vite.config.ts
  src/routes/{Home,Search,Library,Playlist,Artist,Video,Stats}.tsx
  src/components/layout/{Sidebar,TopBar,MobileNav}.tsx
  src/components/track/{TrackCard,TrackRow,TrackMenu}.tsx
  src/components/player/{PlayerBar,SeekBar,VolumeSlider,NowPlaying,EQPanel}.tsx
  src/components/ui/*                       # shadcn
  src/lib/engine.ts                         # singleton audio engine
  src/lib/audioGraph.ts                     # gain/EQ/normalizer chain
  src/lib/format.ts
  src/lib/api.ts                            # typed Worker client
  src/lib/db/{schema,queries}.ts
  src/lib/hooks/{useSearch,useDebounce,useShortcuts,useMediaSession}.ts
  src/store/{player,ui}.ts
  src/sw.ts
```

## 7. API contract

All `/api/*` require `Authorization: Bearer <passphrase>` except:
- `/api/health` (public status check, returns no secrets)
- `/api/stream` (authenticated via its short-lived HMAC-signed `t` query token, because `<audio>` and `<video>` elements cannot attach custom `Authorization` headers)

```
GET  /api/search?q=&type=song|video|album|artist|playlist&limit=&cursor=
  -> { items: DTO[], cursor?: string }
     DTO = { id, title, artist, artistId, album?, albumId?, artwork, duration, kind, explicit }

GET  /api/suggest?q=            -> { items: string[] }

POST /api/resolve  { videoId, mode: "audio" | "video" }
  -> { streamUrl: "/api/stream?t=<signed>", mime, bitrate, expiresAt, itag, duration? }
  404 = no playable format, 410 = gone, 429 = throttled

GET  /api/stream?t=<signed>     # forwards Range, returns 200/206/416
  headers: Accept-Ranges: bytes, Content-Range, Content-Length, Content-Type
  Cache-Control: no-store on 200; private, max-age=3600, immutable on 206
  errors: 401 = missing/malformed/invalid HMAC, 410 = valid HMAC but expired token, 416 = unsatisfiable Range

GET  /api/radio?videoId=        -> { items: DTO[] }   # autoplay continuation
GET  /api/lyrics?title=&artist= -> LRCLIB passthrough
GET  /api/health                -> { ok, canaryAge, clients: {...} }
```

Signed token = `base64url(JSON.stringify({ url, exp, ua?, mime? })) + "." + hmac`.
Verify HMAC first on `/stream` (invalid/tampered → `401`); then check `Date.now() > exp` (expired → `410`).

## 8. Format chains (order matters, do not reorder)

**Audio** (`mode=audio`): `251` opus 160 → `140` aac 128 → `250` opus 70 → `139` aac 48 → `774/141` opus 256 (Premium-only) → `any audio-only` → `muxed 18` (extract audio track).

**Video** (`mode=video`): `18` muxed mp4 360p → `22` muxed 720p → `135+140` (needs MSE) → `any muxed`.

**Client rotation** (on `LOGIN_REQUIRED` / `PO_TOKEN_REQUIRED` / empty formats): `tv` → `android_vr` → `web_music` (search surface, `WEB_REMIX`) → `web_safari`. Log which client served each request to KV (or in-memory + KV batch/canary) so a dying client is visible.

## 9. Audio engine spec (`web/src/lib/engine.ts`)

- Singleton, created at module load. Two `HTMLAudioElement`s (A/B) for crossfade. `crossOrigin="anonymous"` — safe because streams are same-origin.
- Graph: `MediaElementSource → preGain → biquad[10] EQ → compressor → outGain → destination`. Create `MediaElementSource` at most once per `HTMLAudioElement` and resume `AudioContext` on user play gesture.
- States: `idle → resolving → loading → playing ⇄ paused → ended | errored`.
- Single `requestAnimationFrame` loop (not `setInterval`) updates position; loop stops on pause.
- `onerror` / `onstalled` >2s: capture `currentTime`, re-resolve, seek back, resume, max 3 attempts then skip.
- `ended`: repeat=one → seek 0; else advance (respect shuffle); queue end + repeat=off → stop.
- Crossfade: `outGain` ramp 0→1 / 1→0 over configurable 0–12s, next element preloads at `duration - fade`.
- Gapless (fade=0): preload next 8s before end, swap elements.
- Normalization: per-track gain from cached RMS analysis, clamped ±12dB, applied to `preGain`.
- Playback speed: set `preservesPitch = true` on both elements so speed changes preserve pitch.
- Persist volume, muted, EQ curve, fade duration, playback speed in localStorage.
- `useMediaSession`: metadata, play/pause/next/prev/seek handlers, `setPositionState` every tick.

## 10. Phases

### Phase 0 — Scaffold
Worker + Hono + Vite app + Tailwind dark theme + auth middleware + `/api/health` + passphrase prompt/storage UI.
**Accept:** `wrangler dev` serves shell; unauthenticated `/api/search` = 401; `/api/health` = 200.

### Phase 1 — Resolve + Stream  🚧 GATE
`/api/resolve`, `/api/stream`, signing, Range proxy, format chains, client rotation.
**Accept (all via curl, no UI):**
1. `resolve` for 3 known-good video IDs returns 200 with `streamUrl`.
2. `curl -r 0-1023` on the stream URL → `206`, `Content-Range: bytes 0-1023/<total>`, exactly 1024 bytes.
3. `curl -r 500000-` → `206` from correct offset.
4. Tampered token → `401`. Expired token → `410`.
5. Range past EOF → `416`.
6. Resolve on a deleted/nonexistent video → `404`, not `500`.
**Do not proceed until all six pass.**

### Phase 2 — Player
Engine, PlayerBar, seek, volume, transport, MediaSession, keyboard, error recovery.
**Accept:** a hardcoded ID plays, pauses, seeks, resumes after network blip, auto-skips on dead track; lockscreen controls work on Android.

### Phase 3 — Search + Home
Debounced search (250ms), tabs, trending shelves via `/api/search?type=...&q=`, skeletons, empty states, virtualization past 100 rows.
**Accept:** search renders and plays in <1.5s on 4G; no layout shift; keyboard navigable.

### Phase 4 — Library
Dexie playlists, favorites, recents, queue UI (reorder, remove, play-next). Track snapshots stored, not IDs alone.
**Accept:** playlist survives hard reload and offline; delisted track renders greyed with `unavailable`.

### Phase 5 — Offline
Download to IndexedDB blob, LRU eviction with size cap, `navigator.storage.persist()`, downloaded badge, storage meter.
**Accept:** downloaded track plays with network disabled; eviction respects cap; resumes partial downloads (via Range requests).

### Phase 6 — Premium audio features
EQ (10 band + presets), crossfade slider, gapless toggle, normalization, playback speed (`preservesPitch = true`), sleep timer, audio output switch (`setSinkId` where supported, graceful fallback).
**Accept:** EQ visibly alters spectrum; crossfade blends without gap or click; speed change preserves pitch.

### Phase 7 — Discovery
`/api/radio` autoplay continuation, "Made for you" heuristic mix (recents × radio × favorites), synced lyrics panel (LRCLIB), local stats page + yearly wrap, Last.fm scrobble (optional).
**Accept:** radio seeds from last track and never repeats within 20; lyrics scroll-sync; scrobbles fire at 50% or 4min.

### Phase 8 — PWA
Manifest, Workbox, offline shell, install prompt, mobile bottom nav, safe-area insets.
**Accept:** installs to home screen; shell loads offline; Lighthouse PWA pass.

### Phase 9 — Video mode
Own `<video>`, muxed chain, SponsorBlock segment fetch (via Worker or API) + auto-skip, PiP, fullscreen, audio-only toggle.
**Accept:** video plays with zero ads; sponsor segments skip; PiP works.

### Phase 10 — Ops
Scheduled canary (every 15min, resolves a known track, writes KV), `/api/health` surfaces client success rates, stale-client warning in UI.
**Accept:** canary failure visible in health; agent can identify which client died from KV data.

## 11. UI spec

Dark, near-black (`#0a0a0a`) with single accent. Sidebar (Home, Search, Library, playlists) collapses <1024px to bottom nav. Content grid: cards ≥160px, hover play overlay. Player bar fixed 88px: `[art+meta][transport+seek][volume]`. Seek/volume are real `role="slider"` with arrow-key ±5s / ±5%. Space toggle, Shift+←/→ prev/next, M mute. Player bar renders `null` on empty queue. Mobile: 64px bar, seek as thin strip above transport, artwork 40px.

Do not copy Spotify's exact layout on mobile — their bar is cramped; use the mobile variant above.

## 12. Failure matrix

| Signal | Action |
|---|---|
| `LOGIN_REQUIRED` / `PO_TOKEN_REQUIRED` | rotate client, then format, then retry resolve via Worker with alternate surface |
| 403 / 410 mid-stream | re-resolve, seek to `currentTime - 1`, resume |
| 429 | exponential backoff 200/400/800ms, then surface throttle toast |
| empty formats | next chain entry |
| all chains dead | mark `unavailable`, skip, log videoId |
| no network | serve offline blob if present, else greyed row |

## 13. Compliance notes

- `app_name`-style identification on every request; User-Agent set to a real browser/client string matching the active Innertube client.
- No re-hosting of audio beyond a pass-through proxy; nothing persisted server-side except TTL caches and client health counters.
- Artist + title shown in player and in `MediaMetadata`.
- Respect 429s. No bulk catalog mirroring.
- ToS reality: extraction is a gray area; personal use, no store publishing.

## 14. Definition of done

- All phase acceptance criteria pass.
- Zero ads anywhere in the app.
- Cold start to first audio <2.5s on 4G.
- Survives a YouTube player change with only `clients.ts` edits.
- No secret in the client bundle.
- Seek, crossfade, and EQ work while offline-downloaded tracks play.

## 15. Open questions to confirm before Phase 0

1. Domain or `*.workers.dev`?
2. Premium OAuth available, or anonymous-only v1?
3. Offline cap (default 8GB)?
