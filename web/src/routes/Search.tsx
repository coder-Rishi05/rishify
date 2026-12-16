import { Search as SearchIcon } from 'lucide-react';

export function Search() {
  return (
    <div className="space-y-6">
      <div className="relative max-w-xl">
        <SearchIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
        <input
          type="search"
          disabled
          placeholder="Search songs, artists, albums (available in Phase 3)..."
          className="w-full rounded-xl border border-white/10 bg-[#141414] pl-10 pr-4 py-2.5 text-sm text-zinc-400 placeholder:text-zinc-600 cursor-not-allowed"
        />
      </div>
      <div className="rounded-xl border border-dashed border-white/10 bg-[#141414]/50 p-8 text-center text-sm text-zinc-500">
        Catalog search activates in Phase 3 after the Phase 1 resolve/stream gate passes.
      </div>
    </div>
  );
}
