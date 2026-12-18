import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Clock,
  Disc3,
  Heart,
  ListMusic,
  Play,
  Plus,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { VirtualizedTrackList } from '../components/track/VirtualizedTrackList';
import { clearRecents, createPlaylist, deletePlaylist } from '../lib/db/queries';
import { db, type PlaylistRecord } from '../lib/db/schema';
import { usePlayerStore } from '../store/player';
import type { TrackDTO } from '../types/track';

type LibraryTab = 'playlists' | 'favorites' | 'recents';

function PlaylistMosaic({ tracks }: { tracks: TrackDTO[] }) {
  const arts = tracks
    .map((t) => t.artwork)
    .filter(Boolean)
    .slice(0, 4);

  if (arts.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-zinc-900">
        <ListMusic className="h-10 w-10 text-zinc-700" />
      </div>
    );
  }

  if (arts.length < 4) {
    return (
      <img
        src={arts[0]}
        alt=""
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover"
      />
    );
  }

  return (
    <div className="w-full h-full grid grid-cols-2 grid-rows-2">
      {arts.map((src, i) => (
        <img
          key={`${src}-${i}`}
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      ))}
    </div>
  );
}

export function Library() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab: LibraryTab =
    tabParam === 'favorites' || tabParam === 'recents' ? tabParam : 'playlists';

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);

  const playlists = useLiveQuery(
    () => db.playlists.orderBy('updatedAt').reverse().toArray(),
    [],
  );
  const favorites = useLiveQuery(
    () => db.favorites.orderBy('addedAt').reverse().toArray(),
    [],
  );
  const recents = useLiveQuery(
    () => db.recents.orderBy('playedAt').reverse().toArray(),
    [],
  );

  const { currentTrack, status, unavailableIds, playQueue, playNextInQueue, enqueue, toggleShuffle } =
    usePlayerStore();
  const isPlaying = status === 'playing';

  const favTracks: TrackDTO[] = (favorites ?? []).map((f) => f.track);
  const recentTracks: TrackDTO[] = (recents ?? []).map((r) => r.track);

  const setTab = (tab: LibraryTab) => {
    if (tab === 'playlists') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab }, { replace: true });
    }
  };

  const handleCreatePlaylist = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const id = await createPlaylist(trimmed, newDesc);
    setNewName('');
    setNewDesc('');
    setCreating(false);
    navigate(`/playlist/${id}`);
  };

  const handlePlayPlaylist = (pl: PlaylistRecord) => {
    if (pl.tracks.length === 0) return;
    void playQueue(pl.tracks, 0);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Your Library</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Stored locally in IndexedDB — full snapshots work offline and across reloads.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="inline-flex items-center gap-2 rounded-full bg-[#1ed760] hover:bg-[#3be477] text-black font-semibold text-xs px-4 py-2 transition-colors cursor-pointer self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          <span>New Playlist</span>
        </button>
      </div>

      {creating && (
        <form
          onSubmit={handleCreatePlaylist}
          className="rounded-2xl border border-white/10 bg-[#141414] p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
        >
          <div className="flex-1 space-y-1">
            <label htmlFor="new-playlist-name" className="block text-xs text-zinc-400">
              Playlist Name
            </label>
            <input
              id="new-playlist-name"
              type="text"
              autoFocus
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Late Night Synth"
              className="w-full rounded-xl bg-[#0a0a0a] border border-white/10 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#1ed760]"
            />
          </div>
          <div className="flex-1 space-y-1">
            <label htmlFor="new-playlist-desc" className="block text-xs text-zinc-400">
              Description (optional)
            </label>
            <input
              id="new-playlist-desc"
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Mood or notes"
              className="w-full rounded-xl bg-[#0a0a0a] border border-white/10 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#1ed760]"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="rounded-xl bg-[#1ed760] hover:bg-[#3be477] text-black font-semibold text-xs px-4 py-2.5 cursor-pointer"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 text-xs text-zinc-300 px-3.5 py-2.5 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Tabs */}
      <div role="tablist" aria-label="Library sections" className="flex items-center gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'playlists'}
          onClick={() => setTab('playlists')}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'playlists'
              ? 'bg-[#1ed760] text-black'
              : 'bg-[#18181b] text-zinc-300 hover:bg-white/10 border border-white/10'
          }`}
        >
          <ListMusic className="h-3.5 w-3.5" />
          <span>Playlists ({playlists?.length ?? 0})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'favorites'}
          onClick={() => setTab('favorites')}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'favorites'
              ? 'bg-[#1ed760] text-black'
              : 'bg-[#18181b] text-zinc-300 hover:bg-white/10 border border-white/10'
          }`}
        >
          <Heart className="h-3.5 w-3.5" />
          <span>Favorites ({favTracks.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'recents'}
          onClick={() => setTab('recents')}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'recents'
              ? 'bg-[#1ed760] text-black'
              : 'bg-[#18181b] text-zinc-300 hover:bg-white/10 border border-white/10'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          <span>Recents ({recentTracks.length})</span>
        </button>
      </div>

      {/* Playlists View */}
      {activeTab === 'playlists' && (
        <>
          {playlists && playlists.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-[#141414]/60 p-10 text-center space-y-3">
              <Disc3 className="h-10 w-10 text-zinc-700 mx-auto" />
              <p className="text-sm font-medium text-white">No playlists yet</p>
              <p className="text-xs text-zinc-500">
                Create a playlist or add tracks from any Search result menu.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
              {playlists?.map((pl) => (
                <div
                  key={pl.id}
                  onClick={() => navigate(`/playlist/${pl.id}`)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(`/playlist/${pl.id}`);
                    }
                  }}
                  className="group rounded-xl border border-white/10 bg-[#141414] hover:bg-[#1b1b1b] p-3.5 transition-colors cursor-pointer"
                >
                  <div className="relative w-full aspect-square rounded-lg overflow-hidden mb-3 bg-zinc-900">
                    <PlaylistMosaic tracks={pl.tracks} />
                    {pl.tracks.length > 0 && (
                      <button
                        type="button"
                        aria-label={`Play ${pl.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlayPlaylist(pl);
                        }}
                        className="absolute right-2.5 bottom-2.5 h-10 w-10 rounded-full bg-[#1ed760] text-black flex items-center justify-center shadow-xl opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                      >
                        <Play className="h-4 w-4 fill-current ml-0.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                      <p className="text-xs text-zinc-400 truncate mt-0.5">
                        {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete playlist ${pl.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (pl.id !== undefined) void deletePlaylist(pl.id);
                      }}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Favorites View */}
      {activeTab === 'favorites' && (
        <div className="space-y-4">
          {favTracks.length > 0 && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void playQueue(favTracks, 0)}
                className="inline-flex items-center gap-2 rounded-full bg-[#1ed760] hover:bg-[#3be477] text-black font-semibold text-xs px-4 py-2 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play Favorites</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleShuffle();
                  void playQueue(favTracks, 0);
                }}
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-zinc-200 text-xs px-4 py-2 cursor-pointer"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Shuffle</span>
              </button>
            </div>
          )}

          {favTracks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-[#141414]/60 p-10 text-center space-y-2">
              <Heart className="h-8 w-8 text-zinc-700 mx-auto" />
              <p className="text-sm font-medium text-white">No favorite tracks yet</p>
              <p className="text-xs text-zinc-500">
                Click the heart icon on any track row or player bar to save it here.
              </p>
            </div>
          ) : (
            <VirtualizedTrackList
              items={favTracks}
              activeTrackId={currentTrack?.id}
              isPlaying={isPlaying}
              unavailableIds={unavailableIds}
              onPlay={(_item, idx) => void playQueue(favTracks, idx)}
              onPlayNext={playNextInQueue}
              onEnqueue={enqueue}
            />
          )}
        </div>
      )}

      {/* Recents View */}
      {activeTab === 'recents' && (
        <div className="space-y-4">
          {recentTracks.length > 0 && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void playQueue(recentTracks, 0)}
                className="inline-flex items-center gap-2 rounded-full bg-[#1ed760] hover:bg-[#3be477] text-black font-semibold text-xs px-4 py-2 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play Recents</span>
              </button>
              <button
                type="button"
                onClick={() => void clearRecents()}
                className="text-xs text-zinc-400 hover:text-rose-400 cursor-pointer"
              >
                Clear history
              </button>
            </div>
          )}

          {recentTracks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-[#141414]/60 p-10 text-center space-y-2">
              <Clock className="h-8 w-8 text-zinc-700 mx-auto" />
              <p className="text-sm font-medium text-white">No playback history yet</p>
              <p className="text-xs text-zinc-500">
                Tracks you play are snapshotted here automatically for offline browsing.
              </p>
            </div>
          ) : (
            <VirtualizedTrackList
              items={recentTracks}
              activeTrackId={currentTrack?.id}
              isPlaying={isPlaying}
              unavailableIds={unavailableIds}
              onPlay={(_item, idx) => void playQueue(recentTracks, idx)}
              onPlayNext={playNextInQueue}
              onEnqueue={enqueue}
            />
          )}
        </div>
      )}
    </div>
  );
}
