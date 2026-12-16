import { Radio, Sparkles, Shield } from 'lucide-react';
import { useUiStore } from '../store/ui';

export function Home() {
  const { health } = useUiStore();

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#141414] via-[#101813] to-[#0a0a0a] p-6 lg:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#1ed760]/30 bg-[#1ed760]/10 px-3 py-1 text-xs font-medium text-[#1ed760] mb-4">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Phase 0 Shell Ready</span>
        </div>
        <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-white">
          Personal Streaming, Zero Noise.
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-400">
          Same-origin Cloudflare Worker proxy, bearer-protected API routes, and near-black PWA
          foundation. Next up: Phase 1 audio stream resolution and Range proxy.
        </p>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-white/10 bg-[#141414] p-5">
          <div className="flex items-center gap-2.5 text-sm font-medium text-white mb-2">
            <Radio className="h-4 w-4 text-[#1ed760]" />
            <span>Worker Gateway</span>
          </div>
          <p className="text-xs text-zinc-400">
            Status: {health?.ok ? 'Healthy (200 OK)' : 'Pending check'}
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#141414] p-5">
          <div className="flex items-center gap-2.5 text-sm font-medium text-white mb-2">
            <Shield className="h-4 w-4 text-[#1ed760]" />
            <span>Auth Middleware</span>
          </div>
          <p className="text-xs text-zinc-400">
            Bearer passphrase verified against Worker environment.
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#141414] p-5">
          <div className="flex items-center gap-2.5 text-sm font-medium text-white mb-2">
            <Sparkles className="h-4 w-4 text-[#1ed760]" />
            <span>OAuth Mode</span>
          </div>
          <p className="text-xs text-zinc-400">
            {health?.oauthEnabled
              ? 'YT_OAUTH secret detected (256kbps capable).'
              : 'Anonymous v1 mode (YT_OAUTH optional secret unset).'}
          </p>
        </div>
      </section>
    </div>
  );
}
