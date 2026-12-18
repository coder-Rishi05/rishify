import type { KeyboardEvent } from 'react';
import { Disc3, Play } from 'lucide-react';
import { formatDuration } from '../../lib/format';
import type { TrackDTO } from '../../types/track';
import { TrackMenu } from './TrackMenu';

interface TrackCardProps {
  item: TrackDTO;
  isActive?: boolean;
  onSelect: (item: TrackDTO) => void;
}

export function TrackCard({ item, isActive = false, onSelect }: TrackCardProps) {
  const isArtist = item.kind === 'artist';
  const isPlayable = item.kind === 'song' || item.kind === 'video';

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(item);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item)}
      onKeyDown={handleKeyDown}
      className={`group relative text-left rounded-xl border p-3.5 transition-colors cursor-pointer min-w-[160px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760] ${
        isActive
          ? 'border-[#1ed760]/60 bg-[#18211b]'
          : 'border-white/10 bg-[#141414] hover:bg-[#1b1b1b]'
      } ${item.unavailable ? 'opacity-45 grayscale' : ''}`}
    >
      <div
        className={`relative w-full aspect-square overflow-hidden bg-zinc-900 mb-3 ${
          isArtist ? 'rounded-full' : 'rounded-lg'
        }`}
      >
        {item.artwork ? (
          <img
            src={item.artwork}
            alt={item.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Disc3 className="h-9 w-9 text-zinc-700" />
          </div>
        )}

        <span
          aria-hidden="true"
          className="absolute right-2.5 bottom-2.5 h-10 w-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 transition-all"
        >
          <Play className="h-4 w-4 fill-current ml-0.5" />
        </span>
      </div>

      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <p
              className={`text-sm font-semibold truncate ${
                isActive ? 'text-[#1ed760]' : 'text-white'
              }`}
            >
              {item.title}
            </p>
            {item.explicit && (
              <span className="shrink-0 rounded bg-zinc-700/80 px-1 py-0.2 text-[9px] font-bold text-zinc-200">
                E
              </span>
            )}
          </div>

          <p className="text-xs text-zinc-400 truncate mt-0.5">
            {item.unavailable
              ? 'unavailable'
              : isArtist
                ? 'Artist'
                : `${item.artist}${isPlayable && item.duration > 0 ? ` · ${formatDuration(item.duration)}` : ''}`}
          </p>
        </div>

        {isPlayable && (
          <div className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shrink-0">
            <TrackMenu track={item} />
          </div>
        )}
      </div>
    </div>
  );
}
