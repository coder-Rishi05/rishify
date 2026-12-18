import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Play, Radio, Shield, Sparkles } from 'lucide-react';
import { TrackCard } from '../components/track/TrackCard';
import { api } from '../lib/api';
import { usePlayerStore } from '../store/player';
import { useUiStore } from '../store/ui';
import type { TrackDTO, TrackKind } from '../types/track';

interface ShelfConfig {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  type: TrackKind;
  limit: number;
}

const HOME_SHELVES: ShelfConfig[] = [
  {
    id: 'trending-songs',
    title: 'Trending Songs',
    subtitle: 'Popular hits ready for instant zero-ad streaming',
    query: 'top music hits 2026',
    type: 'song',
    limit: 8,
  },
  {
    id: 'featured-albums',
    title: 'Featured Albums',
    subtitle: 'Full albums & EPs from the catalog',
    query: 'best albums',
    type: 'album',
    limit: 6,
  },
  {
    id: 'focus-lofi',
    title: 'Focus & Chill',
    subtitle: 'Instrumental beats for deep work',
    query: 'lofi chill beats',
    type: 'song',
    limit: 8,
  },
  {
    id: 'music-videos',
    title: 'Live & Music Videos',
    subtitle: 'Audio-extracted live sessions & performances',
    query: 'live music session',
    type: 'video',
    limit: 6,
  },
];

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
];

const shelfCache = new Map<string, TrackDTO[]>();

function ShelfSkeleton({ count }: { count: number }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl border border-white/10 bg-[#141414] p-3.5 animate-pulse">
          <div className="w-full aspect-square rounded-lg bg-white/10 mb-3" />
          <div className="h-3.5 w-3/4 rounded bg-white/10 mb-2" />
          <div className="h-3 w-1/2 rounded bg-white/5" />
        </div>
      ))}
    </div>
  );
}

export function Home() {
  const navigate = useNavigate();
  const { health } = useUiStore();
  const { currentTrack, status, unavailableIds, playTrack, playQueue } = usePlayerStore();

  const [shelves, setShelves] = useState<Record<string, TrackDTO[]>>(() => {
    const initial: Record<string, TrackDTO[]> = {};
    for (const cfg of HOME_SHELVES) {
      const cached = shelfCache.get(cfg.id);
      if (cached) initial[cfg.id] = cached;
    }
    return initial;
  });
  const [loadingShelves, setLoadingShelves] = useState<boolean>(
    () => HOME_SHELVES.some((cfg) => !shelfCache.has(cfg.id)),
  );
  const [customId, setCustomId] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const missing = HOME_SHELVES.filter((cfg) => !shelfCache.has(cfg.id));
    if (missing.length === 0) {
      setLoadingShelves(false);
      return;
    }

    Promise.all(
      missing.map(async (cfg) => {
        try {
          const res = await api.search(
            { q: cfg.query, type: cfg.type, limit: cfg.limit },
            controller.signal,
          );
          if (!controller.signal.aborted) {
            shelfCache.set(cfg.id, res.items);
            setShelves((prev) => ({ ...prev, [cfg.id]: res.items }));
          }
        } catch {
          // Leave shelf empty on abort/failure
        }
      }),
    ).finally(() => {
      if (!controller.signal.aborted) {
        setLoadingShelves(false);
      }
    });

    return () => controller.abort();
  }, []);

  const handleCardSelect = (shelfItems: TrackDTO[], item: TrackDTO) => {
    if (item.kind === 'song' || item.kind === 'video') {
      const idx = shelfItems.findIndex((t) => t.id === item.id);
      void playQueue(shelfItems, idx >= 0 ? idx : 0);
      return;
    }
    const q = `${item.title} ${item.artist !== 'YouTube Music' ? item.artist : ''}`.trim();
    navigate(`/search?q=${encodeURIComponent(q)}&type=song`);
  };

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
    <div className="space-y-10">
      {/* Hero Banner */}
      <section className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#141414] via-[#101813] to-[#0a0a0a] p-6 lg:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#1ed760]/30 bg-[#1ed760]/10 px-3 py-1 text-xs font-medium text-[#1ed760] mb-3">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Personal Streaming Deck</span>
          </div>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-white">
            Good listening, zero ads.
          </h1>
          <p className="mt-1.5 max-w-xl text-sm text-zinc-400">
            Search any track in the catalog or jump right into today&apos;s trending shelves.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/search')}
            className="inline-flex items-center gap-2 rounded-full bg-[#1ed760] hover:bg-[#3be477] text-black font-semibold text-sm px-5 py-2.5 transition-colors cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>Explore Search</span>
          </button>
        </div>
      </section>

      {/* Trending Shelves */}
      {HOME_SHELVES.map((cfg) => {
        const items = shelves[cfg.id] ?? [];
        const isLoading = loadingShelves && items.length === 0;

        return (
          <section key={cfg.id} className="space-y-4">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-white">{cfg.title}</h2>
                <p className="text-xs text-zinc-400">{cfg.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  navigate(`/search?q=${encodeURIComponent(cfg.query)}&type=${cfg.type}`)
                }
                className="text-xs font-semibold text-zinc-400 hover:text-[#1ed760] transition-colors cursor-pointer shrink-0"
              >
                See all
              </button>
            </div>

            {isLoading ? (
              <ShelfSkeleton count={cfg.limit} />
            ) : items.length > 0 ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
                {items.map((item) => (
                  <TrackCard
                    key={item.id}
                    item={unavailableIds[item.id] ? { ...item, unavailable: true } : item}
                    isActive={currentTrack?.id === item.id}
                    onSelect={(selected) => handleCardSelect(items, selected)}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-white/10 bg-[#141414]/50 p-6 text-xs text-zinc-500">
                Shelf unavailable right now. Try searching directly in Search.
              </div>
            )}
          </section>
        );
      })}

      {/* Compact Deck Diagnostics & Direct Video ID Probe */}
      <section className="rounded-2xl border border-white/10 bg-[#111113] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-4 text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 text-white font-medium">
              <Radio className="h-3.5 w-3.5 text-[#1ed760]" />
              Engine: <span className="font-mono text-zinc-300">{status}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5 text-[#1ed760]" />
              {health?.ok ? 'Worker OK' : 'Checking'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void playQueue(SOUNDCHECK_TRACKS, 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 px-3 py-1.5 text-xs text-zinc-300 cursor-pointer"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
              <span>Dead-Track Probe</span>
            </button>

            <form onSubmit={handlePlayCustom} className="flex items-center gap-2">
              <input
                id="custom-video-id"
                name="videoId"
                type="text"
                value={customId}
                onChange={(e) => setCustomId(e.target.value)}
                placeholder="Direct videoId..."
                className="rounded-xl border border-white/10 bg-[#0a0a0a] px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#1ed760] w-40"
              />
              <button
                type="submit"
                className="rounded-xl bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                Play ID
              </button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
