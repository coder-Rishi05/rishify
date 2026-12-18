import type { KeyboardEvent } from 'react';
import { Disc3, ListPlus, ListStart, Play, Volume2 } from 'lucide-react';
import { formatDuration } from '../../lib/format';
import type { TrackDTO } from '../../types/track';

interface TrackRowProps {
  item: TrackDTO;
  index: number;
  isActive?: boolean;
  isPlaying?: boolean;
  onPlay: (item: TrackDTO, index: number) => void;
  onPlayNext?: (item: TrackDTO) => void;
  onEnqueue?: (item: TrackDTO) => void;
}

export function TrackRow({
  item,
  index,
  isActive = false,
  isPlaying = false,
  onPlay,
  onPlayNext,
  onEnqueue,
}: TrackRowProps) {
  const isPlayable = item.kind === 'song' || item.kind === 'video';

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      if ((e.target as HTMLElement).tagName === 'BUTTON') return;
      e.preventDefault();
      onPlay(item, index);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextEl = e.currentTarget.nextElementSibling as HTMLElement | null;
      nextEl?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevEl = e.currentTarget.previousElementSibling as HTMLElement | null;
      prevEl?.focus();
    }
  };

  return (
    <div
      role="option"
      aria-selected={isActive}
      tabIndex={0}
      onClick={() => onPlay(item, index)}
      onKeyDown={handleKeyDown}
      className={`group h-16 px-3 rounded-xl flex items-center gap-3 transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760] ${
        isActive ? 'bg-[#18211b]' : 'hover:bg-white/5'
      } ${item.unavailable ? 'opacity-45' : ''}`}
    >
      {/* Index / Play indicator */}
      <div className="w-7 text-center shrink-0">
        {isActive && isPlaying ? (
          <Volume2 className="h-4 w-4 text-[#1ed760] mx-auto animate-pulse" />
        ) : (
          <>
            <span
              className={`text-xs tabular-nums group-hover:hidden ${
                isActive ? 'text-[#1ed760] font-semibold' : 'text-zinc-500'
              }`}
            >
              {index + 1}
            </span>
            <Play className="h-4 w-4 text-white fill-current mx-auto hidden group-hover:block" />
          </>
        )}
      </div>

      {/* Artwork */}
      <div className="h-11 w-11 rounded-md overflow-hidden bg-zinc-900 shrink-0 border border-white/5">
        {item.artwork ? (
          <img
            src={item.artwork}
            alt={item.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Disc3 className="h-5 w-5 text-zinc-700" />
          </div>
        )}
      </div>

      {/* Title & Artist */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <p
            className={`text-sm font-medium truncate ${
              isActive ? 'text-[#1ed760]' : 'text-white'
            }`}
          >
            {item.title}
          </p>
          {item.explicit && (
            <span className="shrink-0 rounded bg-zinc-700/80 px-1 text-[9px] font-bold text-zinc-200">
              E
            </span>
          )}
          {item.unavailable && (
            <span className="shrink-0 rounded bg-rose-500/15 border border-rose-500/30 px-1.5 text-[10px] text-rose-300">
              unavailable
            </span>
          )}
        </div>
        <p className="text-xs text-zinc-400 truncate">
          {item.artist}
          {item.album ? ` · ${item.album}` : ''}
        </p>
      </div>

      {/* Quick Queue Actions */}
      {isPlayable && (onPlayNext || onEnqueue) && (
        <div
          className="hidden sm:flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
        >
          {onPlayNext && (
            <button
              type="button"
              onClick={() => onPlayNext(item)}
              title="Play next"
              aria-label={`Play ${item.title} next`}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <ListStart className="h-4 w-4" />
            </button>
          )}
          {onEnqueue && (
            <button
              type="button"
              onClick={() => onEnqueue(item)}
              title="Add to queue"
              aria-label={`Add ${item.title} to queue`}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <ListPlus className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Duration */}
      <span className="text-xs tabular-nums text-zinc-500 w-11 text-right shrink-0">
        {item.duration > 0 ? formatDuration(item.duration) : '—'}
      </span>
    </div>
  );
}
