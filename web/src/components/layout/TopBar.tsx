import {
  Activity,
  AlertTriangle,
  Download,
  ListMusic,
  LogOut,
  Mic2,
  ShieldCheck,
  SlidersHorizontal,
  WifiOff,
} from 'lucide-react';
import { pwaController } from '../../lib/pwa';
import { usePlayerStore } from '../../store/player';
import { useUiStore } from '../../store/ui';
import { usePwaState } from '../pwa/InstallBanner';

export function TopBar() {
  const {
    health,
    oauthEnabled,
    isOnline,
    queueOpen,
    toggleQueueOpen,
    eqOpen,
    toggleEqOpen,
    nowPlayingOpen,
    toggleNowPlayingOpen,
    lock,
  } = useUiStore();
  const queueLen = usePlayerStore((s) => s.queue.length);
  const eqPreset = usePlayerStore((s) => s.eqPreset);
  const fadeSeconds = usePlayerStore((s) => s.fadeSeconds);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const pwa = usePwaState();
  const hasAudioFx =
    eqPreset !== 'Flat' ||
    fadeSeconds > 0 ||
    Math.abs(playbackRate - 1) > 0.01 ||
    sleepTimerMode !== 'off';

  return (
    <header className="min-h-14 pt-[env(safe-area-inset-top)] shrink-0 border-b border-white/10 bg-[#0a0a0a]/90 backdrop-blur px-4 lg:px-6 flex items-center justify-between gap-4">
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

        {isOnline && health && ((health.staleClients?.length ?? 0) > 0 || health.canaryOk === false) && (
          <div
            className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-300"
            title={`Degraded clients: ${health.staleClients?.join(', ') || 'canary failed'}${
              health.canaryAge !== null ? ` · canary ${health.canaryAge}s ago` : ''
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>
              {health.staleClients?.length
                ? `Client degraded (${health.staleClients[0]})`
                : 'Canary warning'}
            </span>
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

        {pwa.canInstall && !pwa.isStandalone && (
          <button
            type="button"
            onClick={() => void pwaController.promptInstall()}
            aria-label="Install Rishify app"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#1ed760]/40 bg-[#1ed760]/15 hover:bg-[#1ed760]/25 px-2.5 py-1 text-xs font-medium text-[#1ed760] transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Install</span>
          </button>
        )}

        <button
          type="button"
          onClick={toggleNowPlayingOpen}
          aria-label="Open now playing and lyrics"
          aria-expanded={nowPlayingOpen}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
            nowPlayingOpen
              ? 'border-[#1ed760]/40 bg-[#1ed760]/15 text-[#1ed760]'
              : 'border-white/10 bg-[#141414] hover:bg-white/10 text-zinc-300'
          }`}
        >
          <Mic2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Lyrics</span>
        </button>

        <button
          type="button"
          onClick={toggleEqOpen}
          aria-label="Open audio studio"
          aria-expanded={eqOpen}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
            eqOpen || hasAudioFx
              ? 'border-[#1ed760]/40 bg-[#1ed760]/15 text-[#1ed760]'
              : 'border-white/10 bg-[#141414] hover:bg-white/10 text-zinc-300'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Audio FX</span>
        </button>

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
