import { useState, type FormEvent } from 'react';
import { AlertTriangle, Play, Radio, Shield, Sparkles } from 'lucide-react';
import { formatDuration } from '../lib/format';
import { usePlayerStore } from '../store/player';
import { useUiStore } from '../store/ui';
import type { TrackDTO } from '../types/track';

const SOUNDCHECK_TRACKS: TrackDTO[] = [
  {
    id: 'dQw4w9WgXcQ',
    title: 'Never Gonna Give You Up',
    artist: 'Rick Astley',
    artistId: 'UCuAXFkgsw1L7xaCfnd5JJOw',
    album: 'Whenever You Need Somebody',
    artwork: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    duration: 213,
    kind: 'song',
  },
  {
    id: 'zzzzzzzzzzz',
    title: 'Dead Track Probe (Auto-Skip Test)',
    artist: 'Unavailable Source',
    artistId: 'dead-probe',
    artwork: '',
    duration: 0,
    kind: 'song',
  },
  {
    id: 'kJQP7kiw5Fk',
    title: 'Despacito',
    artist: 'Luis Fonsi ft. Daddy Yankee',
    artistId: 'UCxoq-PAQeAdk_zyg8YS0JqA',
    artwork: 'https://i.ytimg.com/vi/kJQP7kiw5Fk/hqdefault.jpg',
    duration: 282,
    kind: 'song',
  },
  {
    id: 'jNQXAC9IVRw',
    title: 'Me at the zoo',
    artist: 'jawed',
    artistId: 'UC4QobU6STFB0P71PMvOGN5A',
    artwork: 'https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg',
    duration: 19,
    kind: 'video',
  },
];

export function Home() {
  const { health } = useUiStore();
  const {
    currentTrack,
    status,
    unavailableIds,
    playTrack,
    playQueue,
  } = usePlayerStore();
  const [customId, setCustomId] = useState('');

  const handlePlayCustom = (e: FormEvent) => {
    e.preventDefault();
    const id = customId.trim();
    if (!id) return;
    void playTrack({
      id,
      title: `Track ${id}`,
      artist: 'YouTube Stream',
      artistId: 'custom',
      artwork: `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`,
      duration: 0,
      kind: 'song',
    });
  };

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#141414] via-[#101813] to-[#0a0a0a] p-6 lg:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#1ed760]/30 bg-[#1ed760]/10 px-3 py-1 text-xs font-medium text-[#1ed760] mb-4">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Phase 2 Player Active</span>
        </div>
        <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-white">
          Personal Streaming, Zero Noise.
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-400">
          Module-scoped A/B audio engine with Web Audio 10-band EQ chain, MediaSession lockscreen
          controls, keyboard shortcuts (Space, Shift+←/→, M), and automatic mid-stream recovery.
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void playQueue(SOUNDCHECK_TRACKS, 0)}
            className="inline-flex items-center gap-2 rounded-full bg-[#1ed760] hover:bg-[#3be477] text-black font-semibold text-sm px-5 py-2.5 transition-colors cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>Play Soundcheck Queue</span>
          </button>

          <button
            type="button"
            onClick={() => void playQueue(SOUNDCHECK_TRACKS, 1)}
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-zinc-200 font-medium text-sm px-4 py-2.5 transition-colors cursor-pointer"
          >
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            <span>Test Dead-Track Auto-Skip</span>
          </button>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">Soundcheck Deck</h2>
            <p className="text-xs text-zinc-400">
              Click any track or queue by YouTube video ID before Phase 3 search lands.
            </p>
          </div>

          <form onSubmit={handlePlayCustom} className="flex items-center gap-2">
            <input
              id="custom-video-id"
              name="videoId"
              type="text"
              value={customId}
              onChange={(e) => setCustomId(e.target.value)}
              placeholder="Play videoId (e.g. dQw4w9WgXcQ)"
              className="rounded-xl border border-white/10 bg-[#141414] px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#1ed760] w-56"
            />
            <button
              type="submit"
              className="rounded-xl bg-white/10 hover:bg-white/20 px-3.5 py-2 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Play ID
            </button>
          </form>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {SOUNDCHECK_TRACKS.map((track, index) => {
            const isActive = currentTrack?.id === track.id;
            const isUnavailable = Boolean(unavailableIds[track.id] || track.unavailable);

            return (
              <button
                key={track.id}
                type="button"
                onClick={() => void playQueue(SOUNDCHECK_TRACKS, index)}
                className={`group text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                  isActive
                    ? 'border-[#1ed760]/60 bg-[#18211b]'
                    : 'border-white/10 bg-[#141414] hover:bg-[#1a1a1a]'
                } ${isUnavailable ? 'opacity-50' : ''}`}
              >
                <div className="relative aspect-video rounded-lg overflow-hidden bg-zinc-900 mb-3">
                  {track.artwork ? (
                    <img
                      src={track.artwork}
                      alt={track.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <AlertTriangle className="h-8 w-8 text-amber-400/70" />
                    </div>
                  )}
                  <div className="absolute right-2.5 bottom-2.5 h-9 w-9 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-lg opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                    <Play className="h-4 w-4 fill-current ml-0.5" />
                  </div>
                </div>

                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-semibold truncate ${
                        isActive ? 'text-[#1ed760]' : 'text-white'
                      }`}
                    >
                      {track.title}
                    </p>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">{track.artist}</p>
                  </div>
                  <span className="text-[11px] tabular-nums text-zinc-500 shrink-0">
                    {isUnavailable ? 'unavailable' : formatDuration(track.duration)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-white/10 bg-[#141414] p-5">
          <div className="flex items-center gap-2.5 text-sm font-medium text-white mb-2">
            <Radio className="h-4 w-4 text-[#1ed760]" />
            <span>Engine State</span>
          </div>
          <p className="text-xs text-zinc-400 font-mono">{status}</p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#141414] p-5">
          <div className="flex items-center gap-2.5 text-sm font-medium text-white mb-2">
            <Shield className="h-4 w-4 text-[#1ed760]" />
            <span>Worker Gateway</span>
          </div>
          <p className="text-xs text-zinc-400">
            {health?.ok ? 'Healthy (200 OK)' : 'Checking...'}
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#141414] p-5">
          <div className="flex items-center gap-2.5 text-sm font-medium text-white mb-2">
            <Sparkles className="h-4 w-4 text-[#1ed760]" />
            <span>Keyboard Controls</span>
          </div>
          <p className="text-xs text-zinc-400">
            Space play/pause · Shift+←/→ track · M mute · Arrows ±5s / ±5%
          </p>
        </div>
      </section>
    </div>
  );
}
