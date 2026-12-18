import { useLiveQuery } from 'dexie-react-hooks';
import {
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { toggleFavorite } from '../../lib/db/queries';
import { db } from '../../lib/db/schema';
import { usePlayerStore } from '../../store/player';
import { useUiStore } from '../../store/ui';
import { DownloadButton } from '../track/DownloadButton';
import { SeekBar } from './SeekBar';
import { VolumeSlider } from './VolumeSlider';

export function PlayerBar() {
  const {
    queue,
    currentTrack,
    status,
    currentTime,
    duration,
    buffered,
    shuffle,
    repeat,
    volume,
    muted,
    errorToast,
    activeClient,
    activeItag,
    togglePlay,
    seek,
    next,
    prev,
    setVolume,
    toggleMute,
    cycleRepeat,
    toggleShuffle,
    clearError,
  } = usePlayerStore();
  const { queueOpen, toggleQueueOpen } = useUiStore();

  const favRecord = useLiveQuery(
    () => (currentTrack ? db.favorites.get(currentTrack.id) : undefined),
    [currentTrack?.id],
  );
  const isFav = Boolean(favRecord);

  // Spec: Player bar renders null on empty queue
  if (queue.length === 0 || !currentTrack) {
    return null;
  }

  const isBusy = status === 'resolving' || status === 'loading';
  const isPlaying = status === 'playing';
  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;

  return (
    <>
      {errorToast && (
        <div
          role="status"
          className="fixed right-4 bottom-36 lg:bottom-24 z-50 flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-[#18181b]/95 backdrop-blur px-3.5 py-2 text-xs text-amber-200 shadow-xl"
        >
          <span>{errorToast}</span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss notification"
            className="text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Mobile Player Bar (64px height, thin seek strip on top, 40px art) */}
      <div className="lg:hidden fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 bg-[#121212]/95 backdrop-blur border-t border-white/10">
        <SeekBar
          currentTime={currentTime}
          duration={duration}
          buffered={buffered}
          onSeek={seek}
          variant="strip"
        />
        <div className="h-16 px-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {currentTrack.artwork ? (
              <img
                src={currentTrack.artwork}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                className="h-10 w-10 rounded-md object-cover shrink-0 bg-zinc-900"
              />
            ) : (
              <div className="h-10 w-10 rounded-md bg-zinc-900 flex items-center justify-center shrink-0">
                <Disc3 className="h-5 w-5 text-zinc-600" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-medium text-white truncate">{currentTrack.title}</p>
              <p className="text-xs text-zinc-400 truncate">
                {currentTrack.artist}
                {isBusy ? ' • Connecting…' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void toggleFavorite(currentTrack)}
              aria-label={isFav ? 'Remove from Favorites' : 'Save to Favorites'}
              className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isFav ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={toggleQueueOpen}
              aria-label="Toggle queue"
              aria-expanded={queueOpen}
              className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                queueOpen ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <ListMusic className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void togglePlay()}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="h-10 w-10 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="h-5 w-5 animate-spin text-[#1ed760]" />
              ) : isPlaying ? (
                <Pause className="h-5 w-5 fill-current" />
              ) : (
                <Play className="h-5 w-5 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void next()}
              aria-label="Next track"
              className="h-10 w-10 rounded-full flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <SkipForward className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Player Bar (fixed 88px: [art+meta] [transport+seek] [volume]) */}
      <footer className="hidden lg:grid fixed inset-x-0 bottom-0 z-40 h-[88px] grid-cols-[minmax(220px,1fr)_minmax(340px,1.5fr)_minmax(200px,1fr)] items-center gap-4 border-t border-white/10 bg-[#0a0a0a]/95 backdrop-blur px-5">
        {/* Left: Art + Metadata */}
        <div className="flex items-center gap-3.5 min-w-0">
          {currentTrack.artwork ? (
            <img
              src={currentTrack.artwork}
              alt={currentTrack.title}
              referrerPolicy="no-referrer"
              className="h-14 w-14 rounded-lg object-cover shrink-0 bg-zinc-900 border border-white/10"
            />
          ) : (
            <div className="h-14 w-14 rounded-lg bg-zinc-900 border border-white/10 flex items-center justify-center shrink-0">
              <Disc3 className="h-6 w-6 text-zinc-600" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">{currentTrack.title}</p>
            <p className="text-xs text-zinc-400 truncate">{currentTrack.artist}</p>
            {activeClient && (
              <p className="text-[10px] text-zinc-500 font-mono truncate mt-0.5">
                {activeClient}
                {activeItag ? ` · itag ${activeItag}` : ''}
                {isBusy ? ' · buffering' : ''}
              </p>
            )}
          </div>
          <DownloadButton track={currentTrack} compact />
          <button
            type="button"
            onClick={() => void toggleFavorite(currentTrack)}
            aria-label={isFav ? 'Remove from Favorites' : 'Save to Favorites'}
            aria-pressed={isFav}
            title={isFav ? 'Remove from Favorites' : 'Save to Favorites'}
            className={`p-1.5 rounded-full transition-colors shrink-0 cursor-pointer ${
              isFav ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Center: Transport + Seek */}
        <div className="flex flex-col items-center gap-1.5 w-full max-w-2xl mx-auto">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Toggle shuffle"
              aria-pressed={shuffle}
              className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                shuffle ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Shuffle className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void prev()}
              aria-label="Previous track"
              title="Previous (Shift+Left)"
              className="p-1.5 text-zinc-300 hover:text-white transition-colors cursor-pointer"
            >
              <SkipBack className="h-5 w-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => void togglePlay()}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title="Play/Pause (Space)"
              className="h-9 w-9 rounded-full bg-white hover:scale-105 text-black flex items-center justify-center transition-transform cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="h-4 w-4 animate-spin text-black" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void next()}
              aria-label="Next track"
              title="Next (Shift+Right)"
              className="p-1.5 text-zinc-300 hover:text-white transition-colors cursor-pointer"
            >
              <SkipForward className="h-5 w-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeat}
              aria-label={`Repeat: ${repeat}`}
              title={`Repeat: ${repeat}`}
              className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                repeat !== 'off' ? 'text-[#1ed760]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <RepeatIcon className="h-4 w-4" />
            </button>
          </div>

          <SeekBar
            currentTime={currentTime}
            duration={duration}
            buffered={buffered}
            onSeek={seek}
          />
        </div>

        {/* Right: Queue + Volume */}
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={toggleQueueOpen}
            aria-label="Toggle queue"
            aria-expanded={queueOpen}
            title="Queue"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition-colors cursor-pointer ${
              queueOpen
                ? 'text-[#1ed760] bg-[#1ed760]/10'
                : 'text-zinc-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <ListMusic className="h-4 w-4" />
            <span className="tabular-nums text-[11px]">{queue.length}</span>
          </button>

          <VolumeSlider
            volume={volume}
            muted={muted}
            onVolumeChange={setVolume}
            onToggleMute={toggleMute}
          />
        </div>
      </footer>
    </>
  );
}
