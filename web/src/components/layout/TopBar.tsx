import { Activity, ListMusic, LogOut, ShieldCheck, WifiOff } from 'lucide-react';
import { usePlayerStore } from '../../store/player';
import { useUiStore } from '../../store/ui';

export function TopBar() {
  const { health, oauthEnabled, isOnline, queueOpen, toggleQueueOpen, lock } = useUiStore();
  const queueLen = usePlayerStore((s) => s.queue.length);

  return (
    <header className="h-14 shrink-0 border-b border-white/10 bg-[#0a0a0a]/90 backdrop-blur px-4 lg:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-2 lg:hidden">
        <span className="font-bold text-base tracking-tight text-white">Rishify</span>
      </div>

      <div className="hidden lg:flex items-center gap-2 text-xs text-zinc-500">
        <span>Zero-ad personal stream</span>
      </div>

      <div className="flex items-center gap-2">
        {!isOnline && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-300">
            <WifiOff className="h-3.5 w-3.5" />
            <span>Offline</span>
          </div>
        )}

        <div
          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#141414] px-2.5 py-1 text-xs text-zinc-300"
          title="Worker health status"
        >
          <Activity
            className={`h-3.5 w-3.5 ${
              !isOnline
                ? 'text-zinc-500'
                : health?.ok
                  ? 'text-[#1ed760]'
                  : 'text-amber-400'
            }`}
          />
          <span>{!isOnline ? 'Local Cache' : health?.ok ? 'Worker OK' : 'Checking'}</span>
        </div>

        {oauthEnabled && (
          <div className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[#1ed760]/30 bg-[#1ed760]/10 px-2.5 py-1 text-xs text-[#1ed760]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>OAuth</span>
          </div>
        )}

        <button
          type="button"
          onClick={toggleQueueOpen}
          aria-label="Open queue"
          aria-expanded={queueOpen}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
            queueOpen
              ? 'border-[#1ed760]/40 bg-[#1ed760]/15 text-[#1ed760]'
              : 'border-white/10 bg-[#141414] hover:bg-white/10 text-zinc-300'
          }`}
        >
          <ListMusic className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Queue</span>
          {queueLen > 0 && <span className="tabular-nums text-[11px]">({queueLen})</span>}
        </button>

        <button
          type="button"
          onClick={lock}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#141414] hover:bg-white/10 px-3 py-1 text-xs text-zinc-300 transition-colors cursor-pointer"
          title="Lock session"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Lock</span>
        </button>
      </div>
    </header>
  );
}
