import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ListMusic,
  Play,
  Plus,
  Radio,
  Trash2,
  X,
} from 'lucide-react';
import { addTrackToPlaylist, createPlaylist } from '../../lib/db/queries';
import { formatDuration } from '../../lib/format';
import { usePlayerStore } from '../../store/player';
import { useUiStore } from '../../store/ui';
import { TrackArtwork } from '../track/TrackArtwork';

export function QueueDrawer() {
  const { queueOpen, setQueueOpen } = useUiStore();
  const {
    queue,
    currentIndex,
    currentTrack,
    status,
    unavailableIds,
    autoplayRadio,
    radioSeeding,
    moveQueueItem,
    removeFromQueue,
    clearQueue,
    jumpToQueueIndex,
    setAutoplayRadio,
    playRadio,
  } = usePlayerStore();

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  if (!queueOpen) return null;

  const handleSaveAsPlaylist = async () => {
    if (queue.length === 0) return;
    const name = `Queue · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const id = await createPlaylist(name);
    for (const track of queue) {
      await addTrackToPlaylist(id, track);
    }
    setSavedNotice(`Saved "${name}"`);
    window.setTimeout(() => setSavedNotice(null), 2500);
  };

  const hasQueue = queue.length > 0;

  return (
    <aside
      aria-label="Playback Queue"
      className={`fixed top-0 right-0 z-50 w-full sm:w-96 bg-[#0e0e10]/98 backdrop-blur-xl border-l border-white/10 shadow-2xl flex flex-col ${
        hasQueue
          ? 'bottom-[calc(7.5rem+env(safe-area-inset-bottom))] lg:bottom-[88px]'
          : 'bottom-[calc(3.5rem+env(safe-area-inset-bottom))] lg:bottom-0'
      }`}
    >
      <div className="h-14 px-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <ListMusic className="h-4 w-4 text-[#1ed760]" />
          <h2 className="text-sm font-semibold text-white">Queue ({queue.length})</h2>
        </div>
        <div className="flex items-center gap-1.5">
          {queue.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => void handleSaveAsPlaylist()}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 px-2.5 py-1 text-[11px] text-zinc-200 cursor-pointer"
                title="Save current queue as a playlist"
              >
                <Plus className="h-3 w-3 text-[#1ed760]" />
                <span>Save</span>
              </button>
              <button
                type="button"
                onClick={clearQueue}
                className="rounded-lg border border-white/10 bg-white/5 hover:bg-rose-500/15 hover:text-rose-300 px-2.5 py-1 text-[11px] text-zinc-300 cursor-pointer"
              >
                Clear
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setQueueOpen(false)}
            aria-label="Close queue"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {savedNotice && (
        <div className="px-4 py-2 bg-[#1ed760]/15 border-b border-[#1ed760]/30 text-xs text-[#1ed760]">
          {savedNotice}
        </div>
      )}

      <div className="px-4 py-2.5 border-b border-white/5 bg-white/[0.02] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Radio className={`h-3.5 w-3.5 shrink-0 ${autoplayRadio ? 'text-[#1ed760]' : 'text-zinc-500'} ${radioSeeding ? 'animate-pulse' : ''}`} />
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-zinc-200 truncate">
              {radioSeeding ? 'Fetching Radio tracks...' : 'Autoplay Radio'}
            </p>
            <p className="text-[10px] text-zinc-500 truncate">
              Never repeats within last 20 plays
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {currentTrack && (
            <button
              type="button"
              onClick={() => void playRadio(currentTrack)}
              disabled={radioSeeding}
              className="rounded-md bg-white/5 hover:bg-white/10 px-2 py-1 text-[10px] font-medium text-[#1ed760] cursor-pointer disabled:opacity-50"
            >
              Seed
            </button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={autoplayRadio}
            aria-label="Toggle autoplay radio continuation"
            onClick={() => setAutoplayRadio(!autoplayRadio)}
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
              autoplayRadio ? 'bg-[#1ed760]' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-black transition-transform ${
                autoplayRadio ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        {queue.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-zinc-500 space-y-2">
            <ListMusic className="h-8 w-8 text-zinc-700" />
            <p className="text-sm text-zinc-400">Your queue is empty</p>
            <p className="text-xs">Play a track or use Add to Queue from Search or Library.</p>
          </div>
        ) : (
          queue.map((track, idx) => {
            const isCurrent = idx === currentIndex;
            const isUnavailable = Boolean(track.unavailable || unavailableIds[track.id]);

            return (
              <div
                key={`${track.id}-${idx}`}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null && dragIndex !== idx) {
                    moveQueueItem(dragIndex, idx);
                  }
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className={`group rounded-xl p-2 flex items-center gap-2.5 border transition-colors ${
                  isCurrent
                    ? 'border-[#1ed760]/40 bg-[#18211b]'
                    : 'border-transparent hover:bg-white/5'
                } ${isUnavailable ? 'opacity-45 grayscale' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => void jumpToQueueIndex(idx)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div className="relative h-10 w-10 rounded-md overflow-hidden bg-zinc-900 shrink-0">
                    <TrackArtwork
                      src={track.artwork}
                      alt={track.title}
                      unavailable={isUnavailable}
                      iconClassName="h-4 w-4 text-zinc-600"
                    />
                    {!isCurrent && (
                      <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Play className="h-3.5 w-3.5 text-white fill-current" />
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p
                        className={`text-xs font-medium truncate ${
                          isCurrent ? 'text-[#1ed760]' : 'text-white'
                        }`}
                      >
                        {track.title}
                      </p>
                      {isUnavailable && (
                        <span className="shrink-0 rounded bg-rose-500/20 px-1 text-[9px] text-rose-300">
                          unavailable
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {isCurrent && status === 'playing' ? 'Playing · ' : ''}
                      {track.artist}
                      {track.duration > 0 ? ` · ${formatDuration(track.duration)}` : ''}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveQueueItem(idx, idx - 1)}
                    aria-label={`Move ${track.title} up in queue`}
                    className="p-1 rounded text-zinc-500 hover:text-white disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === queue.length - 1}
                    onClick={() => moveQueueItem(idx, idx + 1)}
                    aria-label={`Move ${track.title} down in queue`}
                    className="p-1 rounded text-zinc-500 hover:text-white disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromQueue(idx)}
                    aria-label={`Remove ${track.title} from queue`}
                    className="p-1 rounded text-zinc-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
