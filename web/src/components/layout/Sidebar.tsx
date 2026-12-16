import { NavLink } from 'react-router-dom';
import { Home, Search, Library, Disc3, ListMusic } from 'lucide-react';

const navItems = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/search', label: 'Search', icon: Search },
  { to: '/library', label: 'Library', icon: Library },
];

export function Sidebar() {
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
          <ListMusic className="h-4 w-4 text-zinc-600" />
        </div>
        <div className="rounded-xl border border-dashed border-white/10 bg-[#141414]/60 p-3 text-xs text-zinc-500">
          Local playlists unlock in Phase 4.
        </div>
      </div>
    </aside>
  );
}
