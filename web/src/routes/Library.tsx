import { Library as LibraryIcon } from 'lucide-react';

export function Library() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-white">Your Library</h1>
      <div className="rounded-xl border border-dashed border-white/10 bg-[#141414]/50 p-8 flex flex-col items-center justify-center text-center gap-2">
        <LibraryIcon className="h-8 w-8 text-zinc-600" />
        <p className="text-sm text-zinc-400">
          Playlists, favorites, recents, and 8GB offline IndexedDB storage arrive in Phases 4–5.
        </p>
      </div>
    </div>
  );
}
