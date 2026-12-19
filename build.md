<div align="center">

<img src="./docs/assets/hero-player.svg" alt="Rishify Animated Hero Player" width="100%" />

# Rishify — Engineering Build Handbook (`build.md`)

**Zero-infrastructure, ad-free personal music streaming on a single Cloudflare Worker + React 19 PWA**

[![Status](https://img.shields.io/badge/Implemented-Phases_0--11_%2B_Fixes-1db954?style=for-the-badge)](#8-verification-matrix--definition-of-done)
[![Roadmap](https://img.shields.io/badge/Runtime-Verified-1ed760?style=for-the-badge)](#8-verification-matrix--definition-of-done)
[![Edge](https://img.shields.io/badge/Runtime-Cloudflare_Workers_%2B_Hono-38bdf8?style=for-the-badge)](https://developers.cloudflare.com/workers/)
[![Client](https://img.shields.io/badge/Client-React_19_%2B_Dexie_%2B_WebAudio-a78bfa?style=for-the-badge)](https://react.dev/)

</div>

---

## Table of Contents

1. [Executive Overview & Core Invariants](#1-executive-overview--core-invariants)
2. [System Architecture & Visual Diagrams](#2-system-architecture--visual-diagrams)
3. [Phase-by-Phase Implementation Deep Dive (Phases 0–5 baseline)](#3-phase-by-phase-implementation-deep-dive-phases-05-baseline)
4. [Production Engineering Postmortems (Bugs Found & Fixed)](#4-production-engineering-postmortems-bugs-found--fixed)
5. [Complete Repository & Module Reference](#5-complete-repository--module-reference)
6. [Developer Setup, Secrets, Curl Runbook & Deployment](#6-developer-setup-secrets-curl-runbook--deployment)
7. [Implemented Roadmap Blueprint (Phases 6–11)](#7-implemented-roadmap-blueprint-phases-611)
8. [Verification Matrix & Definition of Done](#8-verification-matrix--definition-of-done)
9. [Authoritative External References](#9-authoritative-external-references)

---

## 1. Executive Overview & Core Invariants

**Rishify** is a single-user (up to <=3 concurrent listeners tolerated) personal music streaming platform delivering Spotify-Premium ergonomics backed by YouTube / YouTube Music catalogs at **$0 recurring infrastructure cost**.

> **Current status (Phases 0–11):** All planned phases are implemented and have been exercised in local Chrome against a live `wrangler dev` Worker. Phases 0–5 retain their detailed notes below; Phases 6–11 are summarized in Section 7 and the verification evidence is in Section 8. The app is shared as a single URL plus passphrase; each browser keeps its own local library and offline vault.

### Locked Architectural Assumptions

| ID | Decision | Locked Value | Source |
|---|---|---|---|
| **A1** | Client form factor | Installable PWA (Desktop + Android Chromium) | [`plan.md`](./plan.md) |
| **A2** | Backend topology | Single Cloudflare Worker serving both static SPA assets (`ASSETS`) and `/api/*` same-origin | [`wrangler.toml`](./wrangler.toml) |
| **A3** | YouTube account mode | Optional `YT_OAUTH` secret in Worker env (enables 256kbps Opus + age-restricted playback when configured) | [`.dev.vars.example`](./.dev.vars.example) |
| **A4** | Media scope | Audio-only through Phase 8; dedicated Video mode + SponsorBlock in Phase 9 | [`plan.md`](./plan.md) |
| **A5** | Access control | Single shared bearer passphrase stored in browser `localStorage`, verified via constant-time compare | [`worker/src/index.ts`](./worker/src/index.ts) |
| **A6** | Client persistence | Zero database server — playlists, favorites, recents, and offline chunks live in browser IndexedDB (`Dexie`) | [`web/src/lib/db/schema.ts`](./web/src/lib/db/schema.ts) |
| **Cap** | Default Offline LRU Cap | **8 GB** (with selectable UI presets from `2 MB` test cap up to `8 GB`) | [`web/src/routes/Library.tsx`](./web/src/routes/Library.tsx) |

### Non-Negotiable Architecture Rules

1. **Module-Scoped Singleton Engine:** One `AudioEngine` instance (`web/src/lib/engine.ts`) lives outside React. Components subscribe via Zustand (`web/src/store/player.ts`) and never instantiate audio elements.
2. **Strict Worker Boundary:** The browser never calls `youtube.com`, `youtubei`, or `googlevideo.com` directly. Every catalog query, resolution, and byte stream traverses our same-origin `/api/*` routes.
3. **No IFrames & No HTML Scraping:** No YouTube IFrame Player API (eliminates pre-roll/mid-roll ads and regains Web Audio DSP control) and no HTML `ytInitialData` scraping.
4. **Short-Lived Signed Opaque Tokens:** `/api/resolve` returns `/api/stream?t=<token>`, signed with HMAC-SHA256 (`SIGNING_KEY`). Raw `googlevideo.com` URLs and secrets never touch browser state.
5. **Mandatory Byte-Range Seeking:** `/api/stream` honors RFC 9110 `Range` headers and streams bounded chunks (`206 Partial Content`, `416 Range Not Satisfiable`) so `<audio>` seeking and resumable offline downloads both work cleanly.
6. **Raw HTML5 + Web Audio Graph (No Howler.js):** Dual `HTMLAudioElement` decks (`A`/`B`, `crossOrigin="anonymous"`) feed a 10-band `BiquadFilterNode` + `DynamicsCompressorNode` graph without buffering whole tracks in RAM or locking `<audio>` out of DSP processing.

<img src="./docs/assets/waveform-divider.svg" alt="Animated Audio Spectrum Divider" width="100%" />

---

## 2. System Architecture & Visual Diagrams

### 2.1 Build Progress Timeline (Animated)

<img src="./docs/assets/build-timeline.svg" alt="Rishify Phases 0 through 10 Animated Roadmap" width="100%" />

### 2.2 End-to-End Request & Audio Pipeline (Animated)

<img src="./docs/assets/signal-pipeline.svg" alt="Rishify Signal Pipeline Animation" width="100%" />

### 2.3 Full Edge + Browser Component Architecture (Mermaid)

```mermaid
flowchart LR
    subgraph Browser["Browser Client (React 19 + Vite PWA)"]
        UI["UI Routes & Components (Home, Search, Library, Playlist, PlayerBar)"]
        Store["Zustand Stores (player.ts, ui.ts, offline.ts)"]
        Dexie["IndexedDB rishify-db v2 (tracks, playlists, favorites, recents, offline*)"]
        Engine["Singleton AudioEngine (Dual Decks A/B, Recovery, Preload)"]
        DSP["Web Audio Graph (preGain -> 10-band Biquad EQ -> Compressor -> outGain)"]
        OfflineMgr["Offline Download Manager (256 KiB Range Fetch + LRU Eviction)"]

        UI <-->|Subscribe / Dispatch| Store
        Store <--> Engine
        Engine -->|MediaElementAudioSourceNode| DSP
        Engine -->|Online MISS vs Offline HIT| OfflineMgr
        OfflineMgr <-->|Read / Write Blobs & Metadata| Dexie
        UI <-->|useLiveQuery| Dexie
    end

    subgraph Edge["Cloudflare Worker Same-Origin Edge (worker/src/index.ts)"]
        Assets["Static ASSETS Binding (SPA Fallback)"]
        Auth["Constant-Time Bearer Auth Middleware"]
        SearchAPI["/api/search & /api/suggest"]
        ResolveAPI["/api/resolve (Client Rotation + Acorn Eval + Probe)"]
        StreamAPI["/api/stream (HMAC Verify + 256 KiB Range Proxy)"]
        HealthAPI["/api/health (Public Canary & Client Telemetry)"]
        Cache["Edge caches.default (TTL 120s-600s)"]

        Auth --> SearchAPI
        Auth --> ResolveAPI
        SearchAPI <--> Cache
        ResolveAPI <--> Cache
    end

    subgraph Upstream["YouTube / Googlevideo"]
        YTM["Innertube APIs (tv, android_vr, web_music, web_safari, ios, mweb)"]
        CDN["Googlevideo CDN Media Chunks"]
    end

    UI -->|GET /assets| Assets
    UI -->|Bearer Header| Auth
    Engine -->|GET /api/stream?t=signed| StreamAPI
    OfflineMgr -->|Range bytes=start-end| StreamAPI
    SearchAPI -->|youtubei.js| YTM
    ResolveAPI -->|Player.js Eval + Head Probe| YTM
    StreamAPI -->|Upstream Range Fetch + UA Replay| CDN
```

### 2.4 Dual-Deck Audio Engine & Web Audio DSP Chain (Animated)

<img src="./docs/assets/audio-engine-graph.svg" alt="Rishify Dual-Deck Audio Engine and 10-Band EQ DSP Graph" width="100%" />

### 2.5 Resumable Offline Vault & LRU Eviction Flow (Animated)

<img src="./docs/assets/offline-vault-flow.svg" alt="Rishify Resumable Offline Download and LRU Eviction Animation" width="100%" />

---

## 3. Phase-by-Phase Implementation Deep Dive (Phases 0–5 baseline)

### Phase 0 — Monorepo Scaffold, Edge Auth & Same-Origin Shell

- **Root Workspace ([`package.json`](./package.json), [`wrangler.toml`](./wrangler.toml)):** Configured npm workspaces (`worker`, `web`). `wrangler.toml` sets `compatibility_date = "2025-12-01"`, `compatibility_flags = ["nodejs_compat"]` (required by `youtubei.js`), and binds `./web/dist` as `ASSETS` with `not_found_handling = "single-page-application"` and `run_worker_first = ["/api/*"]`.
- **Hono Router & Security Middleware ([`worker/src/index.ts`](./worker/src/index.ts)):**
  - Every `/api/*` request passes CORS and error normalization (`AppError` in [`worker/src/lib/errors.ts`](./worker/src/lib/errors.ts)).
  - **Auth Exemption Rule:** `/api/health` is public; `/api/stream` performs its own cryptographic HMAC + expiration verification (`?t=...`) because native `<audio src="...">` elements cannot attach custom `Authorization: Bearer` headers.
  - All remaining `/api/*` routes extract `Authorization: Bearer <token>` and compare against `env.APP_PASSPHRASE` using a constant-time XOR byte comparison (`timingSafeEqual`) to avoid timing side-channels.
  - Added `/api/auth/verify` so [`PassphraseGate.tsx`](./web/src/components/auth/PassphraseGate.tsx) can validate user unlock attempts cleanly, while [`ui.ts`](./web/src/store/ui.ts) intentionally keeps the session authenticated across offline browser boots (only locking on an explicit `401`).
- **Dark-First Shell UI:** Built near-black (`#0a0a0a`) Tailwind v4 shell with responsive [`Sidebar.tsx`](./web/src/components/layout/Sidebar.tsx), [`TopBar.tsx`](./web/src/components/layout/TopBar.tsx) (online/offline status pill), and [`MobileNav.tsx`](./web/src/components/layout/MobileNav.tsx) (`< 1024px`).

---

### Phase 1 — Resolve & Range-Proxy Gate (`worker/src/`)

Phase 1 enforced the strict curl gate from `plan.md`: resolve must return playable short-lived tokens, tampered tokens must `401`, expired tokens must `410`, deleted videos must `404`, and `Range` requests must serve `206` / `416`.

```mermaid
sequenceDiagram
    autonumber
    participant Client as Web AudioEngine / Offline
    participant Resolve as Worker POST /api/resolve
    participant YT as Innertube Clients + Eval
    participant Sign as WebCrypto HMAC
    participant Stream as Worker GET /api/stream
    participant CDN as Googlevideo CDN

    Client->>Resolve: POST { videoId, mode, fresh?, excludeClients?, preferMuxed? }
    Resolve->>YT: Rotate tv -> android_vr -> web_music -> web_safari -> ios -> mweb
    YT-->>Resolve: Adaptive + Muxed formats + player.js cipher
    Resolve->>Resolve: Decipher sig & n via Acorn eval.ts + PO token attach
    Resolve->>CDN: Anonymous 0-127 head probe + 1.5 MiB adaptive cutoff check
    CDN-->>Resolve: 206 Partial Content (verifies past-cutoff reachability + length)
    Resolve->>Sign: HMAC-SHA256({ url, exp, ua, mime, len }, SIGNING_KEY)
    Sign-->>Resolve: Signed opaque token t
    Resolve-->>Client: 200 { streamUrl: "/api/stream?t=...", itag, mime, client, expiresAt }

    Client->>Stream: GET /api/stream?t=... (Range: bytes=0-262143)
    Stream->>Sign: Verify HMAC (invalid=401) & exp (expired=410)
    Stream->>Stream: Clamp range span to 256 KiB (MAX_RANGE_CHUNK)
    Stream->>CDN: Fetch clamped Range with matching client User-Agent
    CDN-->>Stream: 206 Content-Range
    Stream-->>Client: 206 Partial Content (immutable cache on 206, no-store on 200)
```

Key design details:
- **Signed Token Format ([`worker/src/lib/sign.ts`](./worker/src/lib/sign.ts)):** Base64url JSON payload `{ url, exp, ua?, mime?, len? }` concatenated with `.` and base64url HMAC-SHA256 signature. Notice `ua` and `len` live inside the HMAC envelope: binding `ua` ensures `/api/stream` impersonates the exact User-Agent (`iOS`, `ANDROID_VR`, `WEB_REMIX`, etc.) that generated the CDN signature, and `len` preserves total byte length when upstream omits `clen`.
- **Format Selection Priority ([`worker/src/yt/formats.ts`](./worker/src/yt/formats.ts)):**
  - `mode="audio"`: `251` (Opus ~160k) -> `140` (AAC 128k) -> `250` (Opus ~70k) -> `139` (AAC 48k) -> `774`/`141` (256k Premium) -> any `audio-only` -> `muxed 18` (progressive MP4 360p fallback). When `preferMuxed: true` is sent during recovery, muxed `18` is promoted ahead of adaptive streams.
  - `mode="video"`: `18` -> `22` -> `135+140` -> any muxed.
- **Range Validator ([`worker/src/lib/range.ts`](./worker/src/lib/range.ts)):** Supports open-ended (`bytes=500000-`), bounded (`bytes=0-1023`), and suffix (`bytes=-500`) ranges; offsets past EOF immediately emit `416 Range Not Satisfiable` with `Content-Range: bytes */<total>`.

---

### Phase 2 — Module-Scoped Audio Engine & Player Bar

- **Audio Graph ([`web/src/lib/audioGraph.ts`](./web/src/lib/audioGraph.ts)):** Lazily initializes `AudioContext` on first user gesture to satisfy browser autoplay policies, then wires:
  ```text
  HTMLAudioElement (A/B)
    -> MediaElementAudioSourceNode
    -> preGain (GainNode, reserved for Phase 6 normalization)
    -> 10x BiquadFilterNode (32, 64, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz)
    -> DynamicsCompressorNode (threshold -18dB, ratio 3, attack 3ms, release 250ms)
    -> outGain (per-deck GainNode for volume + crossfade ramps)
    -> AudioContext.destination
  ```
- **Playback State Machine ([`web/src/lib/engine.ts`](./web/src/lib/engine.ts)):**

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> resolving: playTrack / playQueue
    resolving --> offlineHit: IndexedDB Blob Found
    resolving --> loading: Signed streamUrl Ready
    resolving --> errored: Resolve Failed
    offlineHit --> loading: URL.createObjectURL
    loading --> playing: audio.play resolved
    playing --> paused: togglePlayPause
    paused --> playing: togglePlayPause
    playing --> stalledRecovery: error / stalled > 2s
    stalledRecovery --> resolving: Re-resolve (preferMuxed + excludeClients)
    stalledRecovery --> skippedUnavailable: 3 Attempts Failed then mark unavailable
    playing --> ended: Deck reached duration
    ended --> playing: repeat=one OR next queued track
    ended --> idle: Queue finished & repeat=off
```

- **Resilience & Hardware Controls:**
  - Single `requestAnimationFrame` loop polls `activeDeck.currentTime` while playing and stops immediately on pause/end.
  - Mid-stream stall (`> 2000ms`) or `onerror` captures `currentTime - 1`, waits for `navigator.onLine` if disconnected, requests a fresh `/api/resolve` (`fresh: true`, `preferMuxed: true`, `excludeClients`), seeks back, and resumes (max 3 retries before calling `markUnavailableAndSkip`).
  - [`useMediaSession.ts`](./web/src/lib/hooks/useMediaSession.ts) syncs lockscreen artwork, metadata, seekbar state, and hardware media keys; [`useShortcuts.ts`](./web/src/lib/hooks/useShortcuts.ts) wires `Space` (play/pause), `Shift+ArrowLeft`/`Right` (prev/next), `ArrowLeft`/`Right` (±5s on focus), and `M` (mute).
  - [`PlayerBar.tsx`](./web/src/components/player/PlayerBar.tsx) returns `null` when the queue is empty; renders `88px` desktop (`[Art + Meta + Actions] [Transport + SeekBar] [Queue + VolumeSlider]`) and `64px` mobile with top hairline `SeekBar` strip.

---

### Phase 3 — Search, Home Discovery & Virtualization

- **DTO Normalization ([`worker/src/yt/normalize.ts`](./worker/src/yt/normalize.ts)):** Maps heterogeneous YouTube Music `music.youtubei` items (`MusicResponsiveListItem`, `MusicTwoRowItem`, `Video`, etc.) into a flat contract `{ id, title, artist, artistId, album?, albumId?, artwork, duration, kind, explicit }`.
- **Edge-Cached Catalog APIs:**
  - [`worker/src/routes/search.ts`](./worker/src/routes/search.ts) caches queries in `caches.default` (TTL 600s) and supports typed filtering (`song|video|album|artist|playlist`) plus continuation `cursor` tokens.
  - [`worker/src/routes/suggest.ts`](./worker/src/routes/suggest.ts) serves typeahead query suggestions (TTL 300s).
- **Zero-CLS Client Experience:** [`useDebounce.ts`](./web/src/lib/hooks/useDebounce.ts) (250ms debounce) + [`useSearch.ts`](./web/src/lib/hooks/useSearch.ts) with [`VirtualizedTrackList.tsx`](./web/src/components/track/VirtualizedTrackList.tsx) switching into windowed rendering past 100 rows so long playlists and searches maintain 60fps scrolling.

---

### Phase 4 — Local Dexie Library, Track Snapshots & Queue Drawer

Because network access can drop at any time and YouTube occasionally delists videos, Rishify **never** stores bare track IDs in playlists. Instead, [`schema.ts`](./web/src/lib/db/schema.ts) + [`queries.ts`](./web/src/lib/db/queries.ts) store complete sanitized `TrackSnapshot` records (upserted atomically via `upsertTrackSnapshot`).

```mermaid
erDiagram
    TRACKS {
        string id PK
        string title
        string artist
        string artwork
        number duration
        string kind
        boolean unavailable
        string unavailableReason
        number updatedAt
    }
    PLAYLISTS {
        string id PK
        string name
        string description
        array trackIds
        number createdAt
        number updatedAt
    }
    FAVORITES {
        string trackId PK
        number addedAt
    }
    RECENTS {
        number key PK
        string trackId
        number playedAt
    }
    OFFLINE_META {
        string trackId PK
        string status
        number bytesDownloaded
        number totalBytes
        number lastAccessedAt
        string streamUrl
    }
    OFFLINE_CHUNKS {
        string key PK
        string trackId
        number index
        Blob data
    }
    OFFLINE_BLOBS {
        string trackId PK
        string mime
        number totalBytes
        Blob blob
    }

    TRACKS ||--o{ FAVORITES : "favorited"
    TRACKS ||--o{ RECENTS : "played"
    TRACKS ||--o{ OFFLINE_META : "cached metadata"
    OFFLINE_META ||--o{ OFFLINE_CHUNKS : "256 KiB parts"
    TRACKS ||--o| OFFLINE_BLOBS : "assembled media"
```

- **Library UI ([`Library.tsx`](./web/src/routes/Library.tsx), [`Playlist.tsx`](./web/src/routes/Playlist.tsx)):** Full CRUD for Playlists (including dynamic 4-tile artwork mosaics), Favorites, Recents, and manual `Add by YouTube ID` for edge testing (`zzzzzzzzzzz` cleanly flips `unavailable = true` and renders greyed out with badge).
- **Queue Management ([`QueueDrawer.tsx`](./web/src/components/player/QueueDrawer.tsx)):** Drag/button reordering, play-next injection, item removal, and instant jump-to-index synced with the singleton engine.

---

### Phase 5 — Resumable Offline Vault & LRU Eviction

Implemented in [`web/src/lib/offline.ts`](./web/src/lib/offline.ts), [`web/src/store/offline.ts`](./web/src/store/offline.ts), and [`DownloadButton.tsx`](./web/src/components/track/DownloadButton.tsx):

1. **Chunked Resumable Pipeline (`256 KiB` per step):** Instead of a single fragile `fetch().blob()`, downloads request deterministic `Range: bytes=start-end` slices via `/api/stream`, flushing each slice into IndexedDB `offlineChunks` (`trackId:index`) and updating `offlineMeta.bytesDownloaded`.
2. **Pause / Resume / Network-Drop Safety:** Pausing (`pauseDownload`) cancels only the in-flight chunk; clicking Resume inspects existing `offlineChunks` from index `k`, seamlessly requesting `bytes=(k * 262144)-...`. If the signed `streamUrl` returns `410` or `404` mid-resume, the downloader automatically re-calls `/api/resolve` (`preferMuxed: true`) and continues from the last persisted byte offset without losing earlier chunks!
3. **Finalization & Zero-Network Playback:** Once `bytesDownloaded === totalBytes`, chunks are assembled into a single `Blob` in `offlineBlobs` (`[chunks]` -> `new Blob(...)`), temporary `offlineChunks` are purged, and `AudioEngine.resolvePlayableSource()` checks `getOfflineBlob(track.id)` first — creating a tracked `URL.createObjectURL(blob)` (revoked cleanly on deck unload) so tracks play and seek with **zero network requests**.
4. **Storage Persistence & LRU Cap Enforcement:** `navigator.storage.persist()` shields cached audio from browser eviction under pressure, while [`enforceLruCap`](./web/src/lib/offline.ts) orders completed tracks by `lastAccessedAt` ascending and deletes the oldest cached blobs whenever `usedBytes > offlineCapBytes` (live UI meter + selectable presets: `2 MB`, `5 MB`, `500 MB`, `2 GB`, `8 GB`).

---

## 4. Production Engineering Postmortems (Bugs Found & Fixed)

During live Phase 5 testing against real YouTube Music tracks (`Instant Crush`, `Get Lucky`, etc.), several subtle production failures surfaced in console telemetry (`410 Gone`, `404 Not Found`, `ERR_INTERNET_DISCONNECTED`, missing favicons, broken artwork URLs). Here is the exact root cause and fix for each.

### Postmortem A — Why Anonymous Adaptive Streams Died at 768 KiB / 1 MiB (`403 -> 410`)

- **Symptom:** Official YouTube Music ATV tracks (`khnokW3Mw24`, `4D7u5KF7SP8`, `CAoX8vchMqU`, `8jnJtL-_lBc`) started playing cleanly for ~30 seconds, then aborted mid-song with `/api/stream` returning `410 Gone`.
- **Root Cause:**
  1. Without a minted browser `PO_TOKEN`, `ANDROID_VR` serves adaptive audio only up to ~`786,432` bytes (`768 KiB`) and rejects any `Range` span `>= 512 KiB` with upstream HTTP `403`.
  2. `IOS` (`itag 140`) played some standard videos past 1 MiB, but terminated YouTube Music ATV tracks cleanly at byte `1,048,576` (`1 MiB`) with `403`.
  3. Meanwhile, deciphered progressive `itag 18` (`muxed 360p` from `web_music` / `mweb`) streamed all the way from byte `0` through `1.5 MiB`, `3 MiB`, and EOF with `206` anonymously!
- **Fixes Applied:**
  1. **Bounded Chunk Proxy ([`worker/src/routes/stream.ts`](./worker/src/routes/stream.ts)):** Capped every upstream Googlevideo fetch span to `MAX_RANGE_CHUNK = 262_144` (256 KiB), preventing `>= 512 KiB` upstream rejections and bounding edge Worker memory.
  2. **Past-Cutoff Resolve Probe ([`worker/src/routes/resolve.ts`](./worker/src/routes/resolve.ts)):** When anonymous (`!env.PO_TOKEN && !env.YT_OAUTH`), `/api/resolve` sends a 128-byte probe at `1.5 MiB` (`bytes=1572864-1572991`) against non-muxed adaptive candidates. If Googlevideo responds `403`, `/api/resolve` rejects that truncated adaptive stream at resolve time and transparently advances down the chain to verified deciphered `muxed 18`. (When `PO_TOKEN` or `YT_OAUTH` *is* configured, high-bitrate `251`/`140`/`774` wins directly!)
  3. **Cache Bust:** Incremented resolve cache key to `resolve:v3:...` so stale pre-fix tokens aren't served from `caches.default`.

### Postmortem B — Why `jintr` Failed on Modern YouTube `player.js` Cipher Scripts

- **Symptom:** Clients needing JS signature & `n`-parameter deciphering (`web_music`, `mweb`, `web_safari`) threw `Cannot read properties of undefined (reading 'subscribe')` inside `youtubei.js`'s default `jintr` evaluator.
- **Root Cause:** YouTube's obfuscated player bundle uses ES2022 syntax (`ClassExpression`, `ForInStatement`, `LabeledStatement`, `ChainExpression`, and `SwitchStatement` with mid-block `default:` clauses) that `jintr@3.3.1` cannot evaluate, while Cloudflare Workers block dynamic `new Function` / `eval`.
- **Fix Applied ([`worker/src/yt/eval.ts`](./worker/src/yt/eval.ts)):** Built a pure-JavaScript AST interpreter powered by `acorn@8.19.2` (`evaluatePlayerScript`) supporting full ES2022 constructs (`ClassExpression`, `Super`, `MetaProperty`, `ChainExpression`, `ForInStatement`, `LabeledStatement`, switch fallthrough, lexical closures, hoisting caches, plus a 1,000,000-step safety bound), wired into `Platform.shim.eval` in [`worker/src/yt/decode.ts`](./worker/src/yt/decode.ts). Verified 100% byte-for-byte `{ sig, n }` output parity against native JS execution.

### Postmortem C — Offline Mode Thumbnail Spikes, Broken Artwork & `/favicon.ico` 404s

- **Symptom:** Switching to DevTools Offline triggered repeated `404` / `ERR_INTERNET_DISCONNECTED` console errors for `/favicon.ico` and `i.ytimg.com/.../hqdefault.jpg`.
- **Fixes Applied:**
  1. Added crisp SVG vector favicon [`web/public/favicon.svg`](./web/public/favicon.svg), linked `<link rel="icon">` in [`web/index.html`](./web/index.html), and added a Worker `/favicon.ico` handler returning `/favicon.svg` (or `204` fallback) in [`worker/src/index.ts`](./worker/src/index.ts).
  2. Built reusable [`TrackArtwork.tsx`](./web/src/components/track/TrackArtwork.tsx) (using `referrerPolicy="no-referrer"`, state reset on URL change, and fallback vector `<Music2 />` badge on load error/offline) across `TrackRow`, `TrackCard`, `PlayerBar`, `QueueDrawer`, `Library`, and `Playlist`.

---

## 5. Complete Repository & Module Reference

### Backend (`worker/src/`)

| File | Responsibility | Key Exports / Contracts |
|---|---|---|
| [`index.ts`](./worker/src/index.ts) | Hono entry point, CORS, error trap, auth gate, static asset delegation | `app` (`export default`), `/api/*`, `/favicon.ico` |
| [`types.ts`](./worker/src/types.ts) | Cloudflare bindings & request context types | `Env` (`APP_PASSPHRASE`, `SIGNING_KEY`, `PO_TOKEN?`, `YT_OAUTH?`, `ASSETS?`, `CLIENT_HEALTH?`) |
| [`lib/errors.ts`](./worker/src/lib/errors.ts) | Typed HTTP error normalization | `AppError` (`400`, `401`, `403`, `404`, `410`, `416`, `429`, `502`, `500`) |
| [`lib/cache.ts`](./worker/src/lib/cache.ts) | Edge cache wrapper around `caches.default` | `getCachedJson()`, `putCachedJson()` |
| [`lib/sign.ts`](./worker/src/lib/sign.ts) | WebCrypto HMAC-SHA256 token signer & verifier | `signStreamToken()`, `verifyStreamToken()` |
| [`lib/range.ts`](./worker/src/lib/range.ts) | RFC 9110 `Range` / `Content-Range` helpers | `parseRangeHeader()`, `formatRangeHeader()`, `buildContentRange()` |
| [`yt/eval.ts`](./worker/src/yt/eval.ts) | Acorn ES2022 AST evaluator for `player.js` cipher | `evaluatePlayerScript(source, env)` |
| [`yt/decode.ts`](./worker/src/yt/decode.ts) | `Platform.shim.eval` hook & format URL deciphering | `ensureYoutubeJsEvaluator()`, `decipherFormatUrl()` |
| [`yt/clients.ts`](./worker/src/yt/clients.ts) | Multi-client rotation & health telemetry tracking | `CLIENT_ROTATION` (`tv -> android_vr -> web_music -> web_safari -> ios -> mweb`), `getClientRotation()`, `createInnertubeClient()`, `recordClientAttempt()`, `getClientHealthSnapshot()` |
| [`yt/formats.ts`](./worker/src/yt/formats.ts) | Ordered audio/video candidate selection | `selectFormatCandidates()`, `selectFormat()`, `cleanMimeType()` |
| [`yt/normalize.ts`](./worker/src/yt/normalize.ts) | Innertube response -> canonical DTO mapper | `normalizeMusicItem()` |
| [`routes/health.ts`](./worker/src/routes/health.ts) | Public readiness & OAuth/client diagnostic endpoint | `GET /api/health` |
| [`routes/search.ts`](./worker/src/routes/search.ts) | Catalog search + continuation pagination | `GET /api/search?q=&type=&limit=&cursor=` |
| [`routes/suggest.ts`](./worker/src/routes/suggest.ts) | Search bar autocomplete suggestions | `GET /api/suggest?q=` |
| [`routes/resolve.ts`](./worker/src/routes/resolve.ts) | Client rotation + probe + signed stream token minting | `POST /api/resolve` (`resolve:v3:...`) |
| [`routes/stream.ts`](./worker/src/routes/stream.ts) | Verified 256 KiB Range proxy to Googlevideo | `GET /api/stream?t=...` |

### Frontend (`web/src/` & `web/public/`)

| File | Responsibility | Key Exports / Features |
|---|---|---|
| [`main.tsx`](./web/src/main.tsx) & [`App.tsx`](./web/src/App.tsx) | React 19 router, dark theme shell, `PassphraseGate` wrapper | Routes: `/`, `/search`, `/library`, `/playlist/:id` |
| [`types/track.ts`](./web/src/types/track.ts) | Canonical `Track` DTO matching `/api/search` | `Track`, `TrackKind` |
| [`lib/api.ts`](./web/src/lib/api.ts) | Authenticated `fetch` wrapper injecting `APP_PASSPHRASE` | `searchCatalog()`, `suggestCatalog()`, `resolveStream()`, `fetchHealth()`, `verifyAuth()` |
| [`lib/audioGraph.ts`](./web/src/lib/audioGraph.ts) | 10-band Biquad EQ + DynamicsCompressor Web Audio DSP | `AudioGraph` (`32 Hz .. 16 kHz`) |
| [`lib/engine.ts`](./web/src/lib/engine.ts) | Module-scoped singleton dual-deck audio engine | `audioEngine` (A/B decks, RAF tick, stall recovery, offline blob playback, preloading, queue ops) |
| [`lib/offline.ts`](./web/src/lib/offline.ts) | Resumable 256 KiB downloader, pause/resume, LRU evictor | `startDownload()`, `pauseDownload()`, `resumeDownload()`, `enforceLruCap()`, `getStorageSummary()` |
| [`lib/format.ts`](./web/src/lib/format.ts) | Time (`m:ss`) and byte size formatters | `formatDuration()`, `formatBytes()` |
| [`lib/db/schema.ts`](./web/src/lib/db/schema.ts) | Dexie `rishify-db` v2 schema | 7 IndexedDB object stores |
| [`lib/db/queries.ts`](./web/src/lib/db/queries.ts) | Reactive snapshot CRUD & offline cache helpers | `upsertTrackSnapshot()`, `markTrackUnavailable()`, `toggleFavorite()`, `getOfflineBlob()`, `touchOfflineAccess()` |
| [`lib/hooks/*`](./web/src/lib/hooks/useShortcuts.ts) | Debouncing, search querying, MediaSession & keyboard hotkeys | `useDebounce`, `useSearch`, `useMediaSession`, `useShortcuts` |
| [`store/{ui,player,offline}.ts`](./web/src/store/player.ts) | Zustand reactive bridges for UI, Engine, and Downloads | Auth state, playback telemetry, download progress map |
| [`components/player/*`](./web/src/components/player/PlayerBar.tsx) | Transport UI, accessible `role="slider"` seek/volume, queue drawer | `PlayerBar`, `SeekBar`, `VolumeSlider`, `QueueDrawer` |
| [`components/track/*`](./web/src/components/track/TrackArtwork.tsx) | Artwork fallback, cards, rows, virtualized list, context menu, downloads | `TrackArtwork`, `TrackCard`, `TrackRow`, `VirtualizedTrackList`, `TrackMenu`, `DownloadButton` |
| [`routes/{Home,Search,Library,Playlist}.tsx`](./web/src/routes/Library.tsx) | Main user views & Storage Meter UI | Trending shelves, instant search, playlists, offline manager |

---

## 6. Developer Setup, Secrets, Curl Runbook & Deployment

### 6.1 Local Development & Windows NPM Cache Note

1. **Install dependencies** (on machines with tight `C:\` free space, point `npm_config_cache` to `E:\` first):
   ```powershell
   $env:npm_config_cache = "e:\.npm-cache"
   npm install
   ```
2. **Create `.dev.vars`** from [`.dev.vars.example`](./.dev.vars.example):
   ```dotenv
   APP_PASSPHRASE=change-me-local-dev-passphrase
   SIGNING_KEY=change-me-local-hmac-signing-key-32-chars-min
   # PO_TOKEN=
   # YT_OAUTH=
   ```
3. **Build frontend assets + start Worker + Vite SPA together:**
   ```powershell
   npm run typecheck
   npm run dev:worker   # Runs: npm run build:web && wrangler dev (serves http://127.0.0.1:8787)
   ```

### 6.2 Phase 1 Gate & Stream Verification Curl Runbook

Replace `<PASS>` with your `.dev.vars` `APP_PASSPHRASE`:

```bash
# 1. Public health check (expect 200)
curl -i http://127.0.0.1:8787/api/health

# 2. Protected route without Bearer token (expect 401)
curl -i "http://127.0.0.1:8787/api/search?q=daft+punk"

# 3. Resolve playable signed URL
curl -s -X POST http://127.0.0.1:8787/api/resolve \
  -H "Authorization: Bearer <PASS>" \
  -H "Content-Type: application/json" \
  -d '{"videoId":"4D7u5KF7SP8","mode":"audio"}'

# 4. Deleted / dead video resolve (expect 404, never 500)
curl -i -X POST http://127.0.0.1:8787/api/resolve \
  -H "Authorization: Bearer <PASS>" \
  -H "Content-Type: application/json" \
  -d '{"videoId":"zzzzzzzzzzz","mode":"audio"}'

# 5. Byte-range test (0-1023 -> HTTP 206, Content-Range: bytes 0-1023/<total>, 1024 bytes)
curl -i -r 0-1023 "http://127.0.0.1:8787<streamUrl_from_step_3>"

# 6. Deep past-cutoff test (1.5 MiB -> HTTP 206)
curl -I -r 1572864-1572991 "http://127.0.0.1:8787<streamUrl_from_step_3>"

# 7. Range past EOF (expect 416 Range Not Satisfiable)
curl -I -r 999999999- "http://127.0.0.1:8787<streamUrl_from_step_3>"

# 8. Tampered signature token (expect 401 Unauthorized)
curl -i "http://127.0.0.1:8787/api/stream?t=tampered.token"
```

### 6.3 Production Deploy to Cloudflare (`*.workers.dev`)

```powershell
# Upload secrets once (never committed to git or wrangler.toml)
npx wrangler secret put APP_PASSPHRASE
npx wrangler secret put SIGNING_KEY
# Optional high-bitrate / resilience upgrades:
npx wrangler secret put PO_TOKEN
npx wrangler secret put YT_OAUTH

# Build Vite bundle + deploy single Worker + static ASSETS
npm run deploy
```

> **Note:** The Phase 10 KV namespace (`CLIENT_HEALTH`) and cron trigger (`*/15 * * * *`) are already bound in [`wrangler.toml`](./wrangler.toml), so `wrangler deploy` provisions the canary and telemetry automatically.

### 6.4 Sharing With Other People & Concurrency Notes

- **Single shared key:** Send friends/family the `https://<worker>.<subdomain>.workers.dev` URL and the `APP_PASSPHRASE`. There is no signup, per-user account, or admin UI. To rotate access, change the secret with `npx wrangler secret put APP_PASSPHRASE`; every browser is rejected on its next API call (`401`) and must re-enter the new passphrase. Keep `SIGNING_KEY` secret and stable (changing it invalidates any still-unexpired stream URLs, which clients recover from by re-resolving).
- **Custom domain:** Add a route/domain in the Cloudflare dashboard (Workers → Settings → Domains & Routes) or in `wrangler.toml`; `workers.dev` is fine for a small private group.
- **Local-only data:** Playlists, favorites, recents, stats, settings, and offline downloads live in each browser's IndexedDB/localStorage. They are not shared, synced, or recoverable from the Worker. A person on a new device starts with a fresh local library.
- **Shared limits:** Everyone shares one Worker quota and the same upstream YouTube/IP rate-limit pool. A few concurrent listeners (roughly ≤3) fits personal use, but there are no per-user quotas, isolation, or bandwidth controls. Heavy downloading/streaming by one user can cause `429`/`403`/`410` errors or slower resolves for everyone. Per-user accounts would require a new auth + storage/rate-limit design, not just a config change.
- **Traffic/privacy:** The Worker proxies search/resolve/stream and SponsorBlock/LRCLIB/radio lookups; it does not log listening history server-side (client health counters in KV are aggregate diagnostics only). YouTube/Innertube still sees requests from the Worker rather than each listener's browser.
- **Offline cap guidance:** The default vault cap is 8 GiB. For mobile/shared devices, choose **500 MB–2 GB** in Library → Downloads; each browser enforces its cap independently.

---

## 7. Implemented Roadmap Blueprint (Phases 6–11)

> All items in this section are implemented in the current tree and were verified in local Chrome against a real Worker. The original design bullet points are kept as a concise feature reference; see Section 8 for test results and known environment limits.

```mermaid
flowchart LR
    P6["Phase 6: Premium Audio (EQ Presets, Crossfade, RMS, Speed, Sleep)"] --> P7["Phase 7: Discovery (Radio, Mixes, LRCLIB Lyrics, Stats)"]
    P7 --> P8["Phase 8: PWA Install (Manifest, Workbox, Offline Shell)"]
    P8 --> P9["Phase 9: Video Mode (HTMLVideo, SponsorBlock, PiP)"]
    P9 --> P10["Phase 10: Edge Ops (15m Canary Cron, KV Telemetry, Health UI)"]
    P10 --> P11["Phase 11: Companion, Themes, Command Palette, Playlist Import"]
```

### Phase 6 — Premium Audio Features (`✓ Implemented`)
- **EQ Panel (`EQPanel.tsx`) + Presets:** Expose controls for the 10 existing `BiquadFilterNode` bands in [`audioGraph.ts`](./web/src/lib/audioGraph.ts) (`Flat`, `Bass Boost`, `Vocal`, `Electronic`, `Rock`, `Treble`, `Custom`), persisted in `localStorage`, plus a real-time `AnalyserNode` spectrum bar visualizer.
- **Crossfade (`0–12s`) & Gapless Toggle:** Wire configurable fade slider into the pre-warmed secondary deck (`A <-> B`) using `outGain.gain.linearRampToValueAtTime()` / exponential ramp and 8s lookahead preload when `fade === 0`.
- **Loudness Normalization (`preGain`):** Compute per-track RMS loudness (cached by `track.id`), clamp gain delta to `±12 dB`, and apply smoothly to `preGain`.
- **Pitch-Preserving Playback Speed & Sleep Timer:** Add `0.75x–2.0x` playback rate (`preservesPitch = true`), configurable sleep timer (`15m`, `30m`, `60m`, `End of track`), and Chromium audio output device picker via `HTMLMediaElement.setSinkId()` (gracefully hidden on unsupported browsers).
- **Accept:** EQ visibly changes spectrum analyzer curve; crossfade transitions cleanly without clicks or gaps; speed shifts preserve vocal pitch.

### Phase 7 — Discovery, Synced Lyrics & Local Wrap (`✓ Implemented`)
- **Autoplay Continuation (`worker/src/routes/radio.ts`):** Expose `GET /api/radio?videoId=` returning next-up candidate DTOs via Innertube Up Next / Mix endpoints, deduplicating against the last 20 played IDs on the client.
- **Heuristic "Made for You" Mix:** Generate personalized local mixes combining Dexie `recents`, `favorites`, and `/api/radio` expansions.
- **Synced Lyrics (`worker/src/routes/lyrics.ts` & `NowPlaying.tsx`):** Edge passthrough `GET /api/lyrics?title=&artist=` querying **LRCLIB**, parsing `[mm:ss.xx]` LRC timestamps and auto-scrolling active lines synchronized to `AudioEngine` position.
- **Listening Stats & Yearly Wrap (`Stats.tsx`):** Aggregate Dexie play events (minutes listened, top artists, top tracks, time-of-day heatmap) + optional Last.fm scrobbling at `50%` duration or `4 min`.

### Phase 8 — Full Installable PWA (Workbox + Safe Areas) (`✓ Implemented`)
- **Web App Manifest & Icons:** Proper adaptive icons (`192x192`, `512x512`, `maskable`), `display: "standalone"`, `#0a0a0a` theme/background colors, media shortcuts.
- **Workbox Service Worker (`web/src/sw.ts`):** Precache built app shell chunks (`index.html`, JS, CSS, SVG), `NetworkOnly` for `/api/*` (audio blobs already live in Dexie!), plus `beforeinstallprompt` install banner & Android `env(safe-area-inset-*)` polish.
- **Accept:** Installs to home screen; cold-opens shell while offline. Verified in this run with service-worker activation/control, precache, manifest/icon 200s, and offline-shell reload; Lighthouse CLI was not run in this environment.

### Phase 9 — Ad-Free Video Mode & SponsorBlock (`Video.tsx`) (`✓ Implemented`)
- **Own `<video>` Element:** Switch to Worker `mode="video"` (`18 -> 22 -> 135+140 -> any muxed`) inside custom `<video>` element — zero iframes, zero YouTube ads.
- **SponsorBlock Auto-Skip:** Fetch segment categories (`sponsor`, `intro`, `outro`, `selfpromo`, `music_offtopic`) and skip segments cleanly on tick, plus Picture-in-Picture (`requestPictureInPicture()`), fullscreen, and instant Audio-Only downgrade toggle.

### Phase 10 — Edge Ops, Scheduled Canary & Client Health Telemetry (`✓ Implemented`)
- **Scheduled Cron Probe (`worker/src/lib/canary.ts`):** Every 15 minutes (`*/15 * * * *`), Worker `scheduled()` handler tests known reference video IDs across `CLIENT_ROTATION` and persists per-client success/failure counters into Cloudflare KV (`CLIENT_HEALTH`).
- **Diagnostics Surface:** `GET /api/health` merges live KV telemetry (`canaryAge`, per-client success rates), and the UI surfaces a non-intrusive banner if the primary extraction client degrades so swapping `clients.ts` order takes < 2 minutes.

### Phase 11 — Companion, Themes, Command Palette & Personalization (`✓ Implemented`)
- **Rishi Companion:** Presentation-only animated sprite companion (`Companion.tsx`, `companion/bus.ts`) that reacts to playback events without controlling audio, with hide/reduced-motion behavior.
- **Command Palette:** `Ctrl/Cmd+K` quick actions for playback, panels, navigation, and themes.
- **Themes & Settings:** Multiple theme presets (including Sakura with reduced-motion-aware petals), appearance/motion/startup controls, local profile and diagnostics in `Settings.tsx`.
- **YouTube Playlist Import & Library UX:** Worker `POST /api/playlist` import into local Dexie playlists, richer playlist detail/menus, and the mobile player/panel polish covered by the regression suite.
- **Runtime Fixes:** First-visit PWA reload guard (`hadController`), robust rich-text normalization on Home shelves, and the mobile install-banner placement fix so it sits above the player bar instead of covering playback controls.

---

## 8. Verification Matrix & Definition of Done

| Scope | Status | Verified Behavior |
|---|---|---|
| **Phase 0 Scaffold** | Passed | Unauthenticated `/api/search` -> `401`, `/api/health` -> `200`, authenticated `/api/auth/verify` -> `200`, SPA serves at `http://127.0.0.1:8787/` |
| **Phase 1 Gate (Curl)** | Passed | Signed stream returns `206` at `0-1023`, `1572864-1572991`, `3000000-`; dead ID `zzzzzzzzzzz` -> `404`; tampered token -> `401`; past-EOF -> `416` |
| **Phase 2 Player** | Passed | Chrome verified play/pause, `Space`, seek (`ArrowRight`), mute (`M`), dead track auto-skip, deep seek > 1 MiB (`206`) |
| **Phase 3 Search + Home** | Passed | All 5 search tabs (`song`, `video`, `album`, `artist`, `playlist`), typeahead suggest, continuation `Load more`, virtualized list |
| **Phase 4 Library** | Passed | Dexie persistence across hard reload & DevTools Offline mode; queue reorder/remove/play-next; `unavailable` track greying |
| **Phase 5 Offline Vault** | Passed | Pause/resume chunked download (`262144` bytes/slice), zero-network playback + seek, `2 MB` LRU eviction removing `3.3 MB` older track while preserving `302 KB` newer track |
| **Post-Phase 5 Fixes** | Passed | `npm run typecheck` + `npm run build:web`; zero `404`/`410` errors playing & downloading `Instant Crush` (`5.7 MB`) and `Get Lucky` |
| **Phase 6 Premium DSP** | Passed | Desktop suite (43 checks): EQ preset + custom band, 1.5x pitch-safe speed, crossfade, gapless, normalization, sleep timer, output device select, queue drawer, MediaSession metadata/handlers |
| **Phase 7 Discovery** | Passed | Edge suite: LRCLIB synced lyrics (60 lines, click-to-seek + active line), manual refine search, radio seed appended 1+ tracks from `/api/radio`, autoplay toggle persisted, scrobble milestone fired at threshold + Stats log/clear, Last.fm toggle persisted |
| **Phase 8 PWA & Offline** | Passed | Offline suite (16 checks): SW active + precache, manifest/icons, resumable 256 KiB pause/resume download, 5 MB LRU eviction, offline blob playback with zero resolve/stream requests, vault persistence; mobile suite (15 checks): Android 390×844 emulation, bottom nav/no sidebar, touch gate/search/play, panels fit viewport, install banner no longer blocks controls, no horizontal overflow |
| **Phase 9 Video Mode** | Passed | Video suite (18 checks): muxed `itag 18` resolve/stream, playback advance, seek, speed/pitch, SponsorBlock toggle + fake segment `[25,31]` auto-skip/Undo, PiP entered, Audio-Only SPA downgrade. Fullscreen request reached browser with user activation but headless Chrome denies `TypeError: not granted` (environment limit) |
| **Phase 10 Ops** | Passed (local limits) | KV `CLIENT_HEALTH` binding + cron configured in `wrangler.toml`; `/api/health` and diagnostics UI exercised against local Worker. Scheduled canary is not automatically triggered by `wrangler dev`; no live Cloudflare cron run was performed |
| **Phase 11 Polish + Fixes** | Passed (covered scope) | Companion, command palette, themes, settings, playlist import present; PWA first-visit reload guard, Home rich-text normalization, and mobile install-banner overlap fixed and rebuilt (`typecheck` + `build:web` green). Companion/theme/import flows were not each re-exercised by this run's suites |

### Known Environment & Product Limits
- Headless Chrome cannot grant `requestFullscreen()` even with verified user activation; PWA install prompt, lockscreen MediaSession buttons, real storage quota, background playback, and physical Android touch behavior were only emulated, not tested on a physical phone.
- YouTube resolution can occasionally take 15–60 s or hit upstream 403/410; the engine rotates clients, re-resolves, and surfaces a toast/skip rather than hanging.
- Sharing is single-passphrase only: no per-user accounts, quotas, or synced libraries. See Section 6.4.

---

## 9. Authoritative External References

- **Edge Compute & Static SPA Assets:** [Cloudflare Workers Docs](https://developers.cloudflare.com/workers/) · [Workers Static Assets (`ASSETS` & `run_worker_first`)](https://developers.cloudflare.com/workers/static-assets/) · [Cache API (`caches.default`)](https://developers.cloudflare.com/workers/runtime-apis/cache/) · [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- **Backend Framework, Parsing & Auth:** [Hono Web Framework](https://hono.dev/) · [YouTube.js (`youtubei.js`) Docs](https://ytjs.dev/) · [Acorn JavaScript Parser](https://github.com/acornjs/acorn) · [MDN SubtleCrypto HMAC](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto) · [MDN HTTP Range Requests (`206` / `416`)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Range_requests)
- **Browser Audio, Storage & PWA:** [MDN Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) · [MDN Media Session API](https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API) · [MDN `preservesPitch`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/preservesPitch) · [MDN `setSinkId()`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/setSinkId) · [MDN `StorageManager.persist()`](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager)
- **Client Libraries & Phase 7–9 APIs:** [React 19](https://react.dev/) · [React Router](https://reactrouter.com/) · [Zustand](https://zustand.docs.pmnd.rs/) · [Dexie.js](https://dexie.org/) · [Tailwind CSS](https://tailwindcss.com/docs) · [Workbox PWA](https://developer.chrome.com/docs/workbox) · [LRCLIB Synced Lyrics API](https://lrclib.net/docs) · [SponsorBlock API](https://wiki.sponsor.ajay.app/w/API_Docs)

---

<div align="center">
<img src="./docs/assets/vinyl-footer.svg" alt="Rishify Animated Vinyl Footer" width="100%" />
</div>
