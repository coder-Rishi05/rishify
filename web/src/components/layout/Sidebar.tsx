import { useState, type FormEvent } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, Disc3, Heart, Home, Library, ListMusic, Plus, Search } from 'lucide-react';
import { createPlaylist } from '../../lib/db/queries';
import { db } from '../../lib/db/schema';

const navItems = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/search', label: 'Search', icon: Search },
  { to: '/library', label: 'Library', icon: Library },
  { to: '/stats', label: 'Stats', icon: BarChart3 },
];

export function Sidebar() {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');

  const playlists = useLiveQuery(
    () => db.playlists.orderBy('updatedAt').reverse().toArray(),
    [],
  );
  const favCount = useLiveQuery(() => db.favorites.count(), []) ?? 0;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const id = await createPlaylist(trimmed);
    setName('');
    setCreating(false);
    navigate(`/playlist/${id}`);
  };

  return (
    <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 bg-[#0a0a0a] border-r border-white/10 p-4 gap-6">
      <div className="flex items-center gap-3 px-2 pt-1">
        <div className="h-9 w-9 rounded-lg bg-[#1ed760]/15 border border-[#1ed760]/30 flex items-center justify-center text-[#1ed760]">
          <Disc3 className="h-5 w-5" />
        </div>
        <div>
          <span className="font-bold tracking-tight text-white text-lg">Rishify</span>
          <span className="block text-[10px] uppercase tracking-widest text-zinc-500">
            Personal Deck
          </span>
        </div>
      </div>

      <nav className="space-y-1">
        {navItems.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-[#1b1b1b] text-white'
                  : 'text-zinc-400 hover:text-white hover:bg-white/5'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon className={`h-5 w-5 ${isActive ? 'text-[#1ed760]' : ''}`} />
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="flex-1 flex flex-col min-h-0 border-t border-white/10 pt-4">
        <div className="flex items-center justify-between px-2 mb-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Playlists
          </span>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            aria-label="New playlist"
            title="New playlist"
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {creating && (
          <form onSubmit={handleCreate} className="mb-3 px-1 flex items-center gap-1.5">
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Playlist name..."
              className="flex-1 min-w-0 rounded-lg bg-[#141414] border border-white/10 px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#1ed760]"
            />
            <button
              type="submit"
              className="rounded-lg bg-[#1ed760] hover:bg-[#3be477] text-black text-xs font-semibold px-2.5 py-1.5 cursor-pointer"
            >
              Add
            </button>
          </form>
        )}

        <div className="flex-1 overflow-y-auto space-y-1 pr-1">
          <NavLink
            to="/library?tab=favorites"
            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-white/5 transition-colors"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span className="h-6 w-6 rounded-md bg-gradient-to-br from-[#1ed760]/40 to-emerald-900/60 flex items-center justify-center shrink-0">
                <Heart className="h-3.5 w-3.5 text-[#1ed760] fill-current" />
              </span>
              <span className="truncate font-medium">Favorites</span>
            </span>
            <span className="text-[11px] tabular-nums text-zinc-500">{favCount}</span>
          </NavLink>

          {playlists?.map((pl) => (
            <NavLink
              key={pl.id}
              to={`/playlist/${pl.id}`}
              className={({ isActive }) =>
                `flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                  isActive
                    ? 'bg-[#1b1b1b] text-white'
                    : 'text-zinc-400 hover:text-white hover:bg-white/5'
                }`
              }
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <ListMusic className="h-4 w-4 shrink-0 text-zinc-500" />
                <span className="truncate">{pl.name}</span>
              </span>
              <span className="text-[11px] tabular-nums text-zinc-500 shrink-0">
                {pl.tracks.length}
              </span>
            </NavLink>
          ))}

          {playlists && playlists.length === 0 && !creating && (
            <p className="px-2.5 py-2 text-[11px] text-zinc-600">
              No playlists yet. Click + to create one.
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
