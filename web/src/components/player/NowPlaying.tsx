import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Disc3,
  Loader2,
  Mic2,
  Music,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { LyricsResponse } from '../../lib/api';
import { formatDuration } from '../../lib/format';
import { fetchLyricsCached, findActiveLyricIndex } from '../../lib/lyrics';
import { usePlayerStore } from '../../store/player';
import { useUiStore } from '../../store/ui';
import { TrackArtwork } from '../track/TrackArtwork';

export function NowPlaying() {
  const { nowPlayingOpen, setNowPlayingOpen } = useUiStore();
  const {
    queue,
    currentTrack,
    status,
    currentTime,
    activeClient,
    activeItag,
    radioSeeding,
    sessionListenedSec,
    sessionThresholdSec,
    sessionScrobbled,
    seek,
    playRadio,
  } = usePlayerStore();

  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [customSearchOpen, setCustomSearchOpen] = useState(false);
  const [queryTitle, setQueryTitle] = useState('');
  const [queryArtist, setQueryArtist] = useState('');
  const [userScrolled, setUserScrolled] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const userScrollTimerRef = useRef<number | null>(null);
  const lastAutoScrolledIdxRef = useRef<number>(-1);

  const hasQueue = queue.length > 0;

  useEffect(() => {
    if (!currentTrack) {
      setLyrics(null);
      setErrorMsg(null);
      return;
    }

    setQueryTitle(currentTrack.title);
    setQueryArtist(currentTrack.artist);
    setCustomSearchOpen(false);
    setUserScrolled(false);
    lastAutoScrolledIdxRef.current = -1;

    if (!nowPlayingOpen) return;

    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    fetchLyricsCached(
      {
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        duration: currentTrack.duration,
      },
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setLyrics(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLyrics(null);
          setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch lyrics');
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artist, currentTrack?.album, currentTrack?.duration, nowPlayingOpen]);

  const syncedLines = useMemo(() => lyrics?.synced ?? [], [lyrics]);
  const activeIdx = useMemo(
    () => findActiveLyricIndex(syncedLines, currentTime),
    [syncedLines, currentTime],
  );

  useEffect(() => {
    if (!nowPlayingOpen || userScrolled || activeIdx < 0) return;
    if (lastAutoScrolledIdxRef.current === activeIdx) return;
    lastAutoScrolledIdxRef.current = activeIdx;

    const container = containerRef.current;
    const lineEl = lineRefs.current.get(activeIdx);
    if (!container || !lineEl) return;

    const targetTop = Math.max(
      0,
      lineEl.offsetTop - container.clientHeight * 0.42 + lineEl.clientHeight * 0.5,
    );
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [activeIdx, nowPlayingOpen, userScrolled]);

  const markManualScroll = () => {
    setUserScrolled(true);
    if (userScrollTimerRef.current !== null) {
      window.clearTimeout(userScrollTimerRef.current);
    }
    userScrollTimerRef.current = window.setTimeout(() => {
      setUserScrolled(false);
    }, 4500);
  };

  const handleManualSearch = async (e: FormEvent) => {
    e.preventDefault();
    const title = queryTitle.trim();
    if (!title) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchLyricsCached({
        title,
        artist: queryArtist.trim(),
        duration: currentTrack?.duration,
      });
      setLyrics(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lyrics search failed');
    } finally {
      setLoading(false);
    }
  };

  if (!nowPlayingOpen) return null;

  const scrobbleRemaining = Math.max(0, sessionThresholdSec - sessionListenedSec);
  const scrobblePct =
    sessionThresholdSec > 0 ? Math.min(100, Math.round((sessionListenedSec / sessionThresholdSec) * 100)) : 0;

  return (
    <aside
      aria-label="Now Playing and Synced Lyrics"
      className={`fixed top-0 right-0 z-50 w-full sm:w-[440px] bg-[#0e0e10]/98 backdrop-blur-xl border-l border-white/10 shadow-2xl flex flex-col ${
        hasQueue
          ? 'bottom-[calc(7.5rem+env(safe-area-inset-bottom))] lg:bottom-[88px]'
          : 'bottom-[calc(3.5rem+env(safe-area-inset-bottom))] lg:bottom-0'
      }`}
    >
      {/* Header */}
      <div className="h-14 px-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Mic2 className="h-4 w-4 text-[#1ed760]" />
          <h2 className="text-sm font-semibold text-white">Now Playing &amp; Lyrics</h2>
        </div>
        <div className="flex items-center gap-1.5">
          {currentTrack && (
            <button
              type="button"
              onClick={() => setCustomSearchOpen((v) => !v)}
              aria-label="Refine lyrics search"
              title="Search lyrics manually"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                customSearchOpen ? 'text-[#1ed760] bg-[#1ed760]/10' : 'text-zinc-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setNowPlayingOpen(false)}
            aria-label="Close now playing"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!currentTrack ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2 text-zinc-500">
          <Disc3 className="h-10 w-10 text-zinc-700" />
          <p className="text-sm text-zinc-300 font-medium">Nothing playing right now</p>
          <p className="text-xs">Start any song or mix to view synced lyrics and seed radio.</p>
        </div>
      ) : (
        <>
          {/* Track Showcase Card */}
          <div className="p-4 border-b border-white/10 space-y-3 shrink-0 bg-gradient-to-b from-white/[0.03] to-transparent">
            <div className="flex items-center gap-3.5">
              <div className="h-16 w-16 rounded-xl overflow-hidden bg-zinc-900 border border-white/10 shrink-0 shadow-lg">
                <TrackArtwork
                  src={currentTrack.artwork}
                  alt={currentTrack.title}
                  unavailable={currentTrack.unavailable}
                  iconClassName="h-7 w-7 text-zinc-600"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white truncate">{currentTrack.title}</p>
                <p className="text-xs text-zinc-400 truncate">{currentTrack.artist}</p>
                {currentTrack.album && (
                  <p className="text-[11px] text-zinc-500 truncate">{currentTrack.album}</p>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                  {activeClient && (
                    <span className="rounded bg-white/5 px-1.5 py-0.5 text-zinc-400">
                      {activeClient}
                      {activeItag ? ` · ${activeItag}` : ''}
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
                      sessionScrobbled
                        ? 'bg-[#1ed760]/15 text-[#1ed760]'
                        : 'bg-white/5 text-zinc-400'
                    }`}
                  >
                    {sessionScrobbled ? (
                      <>
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        <span>Scrobbled</span>
                      </>
                    ) : (
                      <span>
                        Scrobble {scrobblePct}% ({formatDuration(scrobbleRemaining)} left)
                      </span>
                    )}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void playRadio(currentTrack)}
                disabled={radioSeeding}
                title="Seed Radio queue from this track"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#1ed760]/15 border border-[#1ed760]/30 hover:bg-[#1ed760]/25 px-3 py-1.5 text-[11px] font-semibold text-[#1ed760] shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Radio className={`h-3.5 w-3.5 ${radioSeeding ? 'animate-pulse' : ''}`} />
                <span>Radio</span>
              </button>
            </div>

            {customSearchOpen && (
              <form onSubmit={(e) => void handleManualSearch(e)} className="grid grid-cols-[1fr_1fr_auto] gap-1.5 pt-1">
                <input
                  id="lyrics-query-title"
                  name="lyricsTitle"
                  type="text"
                  value={queryTitle}
                  onChange={(e) => setQueryTitle(e.target.value)}
                  placeholder="Track title..."
                  className="rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#1ed760]"
                />
                <input
                  id="lyrics-query-artist"
                  name="lyricsArtist"
                  type="text"
                  value={queryArtist}
                  onChange={(e) => setQueryArtist(e.target.value)}
                  placeholder="Artist..."
                  className="rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#1ed760]"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#1ed760] hover:bg-[#3be477] text-black text-xs font-semibold px-3 py-1.5 cursor-pointer"
                >
                  Find
                </button>
              </form>
            )}
          </div>

          {/* Lyrics Viewport */}
          <div className="relative flex-1 min-h-0">
            {userScrolled && syncedLines.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setUserScrolled(false);
                  lastAutoScrolledIdxRef.current = -1;
                }}
                className="absolute bottom-4 right-4 z-10 inline-flex items-center gap-1.5 rounded-full bg-[#1ed760] text-black font-semibold text-xs px-3 py-1.5 shadow-lg cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Sync to track</span>
              </button>
            )}

            <div
              ref={containerRef}
              onWheel={markManualScroll}
              onTouchMove={markManualScroll}
              className="h-full overflow-y-auto px-5 py-6"
            >
              {loading ? (
                <div className="h-full flex flex-col items-center justify-center gap-2.5 text-zinc-400">
                  <Loader2 className="h-6 w-6 animate-spin text-[#1ed760]" />
                  <p className="text-xs">Searching LRCLIB synced lyrics...</p>
                </div>
              ) : errorMsg ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-2 text-zinc-400">
                  <Music className="h-8 w-8 text-zinc-700" />
                  <p className="text-xs text-rose-300">{errorMsg}</p>
                </div>
              ) : lyrics?.instrumental ? (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-2 text-zinc-400">
                  <Sparkles className="h-8 w-8 text-[#1ed760]" />
                  <p className="text-sm font-semibold text-white">Instrumental Track</p>
                  <p className="text-xs text-zinc-500">Enjoy the music — no vocal lyrics reported.</p>
                </div>
              ) : syncedLines.length > 0 ? (
                <div className="space-y-3 pb-16" role="list" aria-label="Synced lyrics lines">
                  {syncedLines.map((line, idx) => {
                    const isActive = idx === activeIdx;
                    const isPast = activeIdx >= 0 && idx < activeIdx;
                    return (
                      <button
                        key={`${line.time}-${idx}`}
                        ref={(el) => {
                          if (el) lineRefs.current.set(idx, el);
                          else lineRefs.current.delete(idx);
                        }}
                        type="button"
                        role="listitem"
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => {
                          setUserScrolled(false);
                          seek(line.time);
                        }}
                        className={`w-full text-left rounded-xl px-3 py-1.5 transition-all cursor-pointer flex items-baseline gap-3 ${
                          isActive
                            ? 'bg-[#1ed760]/12 text-[#1ed760] text-base font-bold scale-[1.01]'
                            : isPast
                              ? 'text-zinc-500 hover:text-zinc-300 text-sm font-medium'
                              : 'text-zinc-300 hover:text-white text-sm font-medium'
                        }`}
                      >
                        <span className="text-[10px] font-mono tabular-nums text-zinc-600 shrink-0 w-9">
                          {formatDuration(line.time)}
                        </span>
                        <span className="leading-snug">{line.text || '♪'}</span>
                      </button>
                    );
                  })}
                  <p className="pt-4 text-[10px] text-zinc-600 text-center">
                    Synced lyrics via LRCLIB · Click any line to jump
                    {status === 'paused' ? ' · Paused' : ''}
                  </p>
                </div>
              ) : lyrics?.plainLyrics ? (
                <div className="space-y-4 pb-12">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-2.5 py-1 text-[10px] text-zinc-400">
                    <span>Plain Lyrics (timestamps unavailable on LRCLIB)</span>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-zinc-300">
                    {lyrics.plainLyrics}
                  </pre>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-2 text-zinc-500">
                  <Mic2 className="h-8 w-8 text-zinc-700" />
                  <p className="text-sm text-zinc-300 font-medium">No lyrics found</p>
                  <p className="text-xs max-w-xs">
                    Try the search icon above to strip album suffixes or adjust the title/artist query.
                  </p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
