import { useState, type FormEvent } from 'react';
import { Disc3, Lock, ArrowRight } from 'lucide-react';
import { useUiStore } from '../../store/ui';

export function PassphraseGate() {
  const [passphrase, setPassphrase] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { authError, unlock } = useUiStore();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    await unlock(passphrase);
    setSubmitting(false);
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#141414] p-7 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-[#1ed760]/15 border border-[#1ed760]/30 flex items-center justify-center text-[#1ed760]">
            <Disc3 className="h-6 w-6 animate-[spin_6s_linear_infinite]" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-white">Rishify</h1>
            <p className="text-xs text-zinc-400">Personal streaming deck</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="passphrase" className="block text-xs font-medium text-zinc-400 mb-2">
              Shared Access Passphrase
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
              <input
                id="passphrase"
                type="password"
                autoFocus
                autoComplete="current-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Enter Worker passphrase"
                className="w-full rounded-xl bg-[#0a0a0a] border border-white/10 pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#1ed760] transition-colors"
              />
            </div>
          </div>

          {authError && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
              {authError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#1ed760] hover:bg-[#3be477] disabled:opacity-60 text-black font-semibold text-sm py-2.5 transition-colors cursor-pointer"
          >
            {submitting ? 'Verifying...' : 'Unlock Player'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
