import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  Disc3,
  HardDrive,
  Heart,
  ListMusic,
  Pause,
  Play,
  Plus,
  RotateCw,
  ShieldCheck,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { VirtualizedTrackList } from '../components/track/VirtualizedTrackList';
import { clearRecents, createPlaylist, deletePlaylist } from '../lib/db/queries';
import { db, type PlaylistRecord } from '../lib/db/schema';
import { formatBytes, formatDuration } from '../lib/format';
import { useOfflineStore } from '../store/offline';
import { usePlayerStore } from '../store/player';
import type { TrackDTO } from '../types/track';

type LibraryTab = 'playlists' | 'favorites' | 'recents' | 'downloads';

const CAP_PRESETS = [
  { label: '2 MB', bytes: 2 * 1024 * 1024 },
  { label: '5 MB', bytes: 5 * 1024 * 1024 },
  { label: '500 MB', bytes: 500 * 1024 * 1024 },
  { label: '2 GB', bytes: 2 * 1024 * 1024 * 1024 },
  { label: '8 GB', bytes: 8 * 1024 * 1024 * 1024 },
];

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
    tabParam === 'favorites' || tabParam === 'recents' || tabParam === 'downloads'
      ? tabParam
      : 'playlists';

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
  const offlineItems = useLiveQuery(
    () => db.offlineMeta.orderBy('updatedAt').reverse().toArray(),
    [],
  );

  const {
    capBytes,
    offlineBytes,
    browserUsage,
    browserQuota,
    persisted,
    refreshStorage,
    setCapBytes,
    requestPersist,
    startDownload,
    pauseDownload,
    removeDownload,
    clearAll,
  } = useOfflineStore();

  const {
    currentTrack,
    status,
    unavailableIds,
    playQueue,
    playTrack,
    playNextInQueue,
    enqueue,
    toggleShuffle,
  } = usePlayerStore();
  const isPlaying = status === 'playing';

  useEffect(() => {
    void refreshStorage();
  }, [refreshStorage, offlineItems?.length]);

  const favTracks: TrackDTO[] = (favorites ?? []).map((f) => f.track);
  const recentTracks: TrackDTO[] = (recents ?? []).map((r) => r.track);
  const completedOfflineTracks: TrackDTO[] = (offlineItems ?? [])
    .filter((m) => m.status === 'complete')
    .map((m) => m.track);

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

  const capPct = capBytes > 0 ? Math.min(100, Math.round((offlineBytes / capBytes) * 100)) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Your Library</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Local snapshots &amp; IndexedDB offline vault — survives hard reload and zero network.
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
      <div role="tablist" aria-label="Library sections" className="flex flex-wrap items-center gap-2">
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

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'downloads'}
          onClick={() => setTab('downloads')}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'downloads'
              ? 'bg-[#1ed760] text-black'
              : 'bg-[#18181b] text-zinc-300 hover:bg-white/10 border border-white/10'
          }`}
        >
          <ArrowDownToLine className="h-3.5 w-3.5" />
          <span>Downloads ({offlineItems?.length ?? 0})</span>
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

      {/* Downloads & Storage Meter View */}
      {activeTab === 'downloads' && (
        <div className="space-y-6">
          {/* Storage Meter Card */}
          <section className="rounded-2xl border border-white/10 bg-[#141414] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-[#1ed760]/15 border border-[#1ed760]/30 flex items-center justify-center text-[#1ed760]">
                  <HardDrive className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-white">Offline Storage Vault</h2>
                  <p className="text-xs text-zinc-400">
                    {formatBytes(offlineBytes)} used of {formatBytes(capBytes)} cap ({capPct}%)
                    {browserQuota ? ` · Browser quota ${formatBytes(browserQuota)}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {persisted ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1ed760]/30 bg-[#1ed760]/10 px-3 py-1 text-[11px] font-medium text-[#1ed760]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Persistent Storage</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void requestPersist()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-1 text-[11px] text-zinc-200 cursor-pointer"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-zinc-400" />
                    <span>Request Persistent Storage</span>
                  </button>
                )}

                {offlineItems && offlineItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void clearAll()}
                    className="rounded-full border border-rose-500/20 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1 text-[11px] text-rose-300 cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>

            {/* Meter Bar */}
            <div
              role="progressbar"
              aria-label="Offline storage usage"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={capPct}
              className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden"
            >
              <div
                className="h-full bg-[#1ed760] transition-[width] duration-300"
                style={{ width: `${capPct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-zinc-500 mr-1">LRU Cap:</span>
                {CAP_PRESETS.map((preset) => {
                  const active = capBytes === preset.bytes;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => void setCapBytes(preset.bytes)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1ed760] text-black'
                          : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {browserUsage !== undefined && (
                <span className="text-[11px] text-zinc-500">
                  Origin IndexedDB usage: {formatBytes(browserUsage)}
                </span>
              )}
            </div>
          </section>

          {completedOfflineTracks.length > 0 && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void playQueue(completedOfflineTracks, 0)}
                className="inline-flex items-center gap-2 rounded-full bg-[#1ed760] hover:bg-[#3be477] text-black font-semibold text-xs px-4 py-2 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play Downloaded ({completedOfflineTracks.length})</span>
              </button>
            </div>
          )}

          {!offlineItems || offlineItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-[#141414]/60 p-10 text-center space-y-2">
              <ArrowDownToLine className="h-8 w-8 text-zinc-700 mx-auto" />
              <p className="text-sm font-medium text-white">No offline downloads yet</p>
              <p className="text-xs text-zinc-500">
                Click the download button on any track, playlist, or player bar to cache it locally.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {offlineItems.map((item) => {
                const pct =
                  item.totalBytes > 0
                    ? Math.min(100, Math.round((item.downloadedBytes / item.totalBytes) * 100))
                    : 0;
                const isActive = currentTrack?.id === item.trackId;

                return (
                  <div
                    key={item.trackId}
                    className={`rounded-xl border p-3.5 flex items-center gap-3.5 transition-colors ${
                      isActive
                        ? 'border-[#1ed760]/40 bg-[#18211b]'
                        : 'border-white/10 bg-[#141414]'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={item.status !== 'complete'}
                      onClick={() => void playTrack(item.track)}
                      aria-label={`Play offline track ${item.track.title}`}
                      className="relative h-12 w-12 rounded-lg overflow-hidden bg-zinc-900 shrink-0 disabled:cursor-default cursor-pointer"
                    >
                      {item.track.artwork ? (
                        <img
                          src={item.track.artwork}
                          alt={item.track.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Disc3 className="h-5 w-5 text-zinc-600" />
                        </div>
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <p
                          className={`text-sm font-medium truncate ${
                            isActive ? 'text-[#1ed760]' : 'text-white'
                          }`}
                        >
                          {item.track.title}
                        </p>
                        {item.status === 'complete' && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#1ed760]/15 border border-[#1ed760]/30 px-1.5 py-0.5 text-[10px] font-medium text-[#1ed760] shrink-0">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Downloaded</span>
                          </span>
                        )}
                        {item.status === 'partial' && (
                          <span className="rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 shrink-0">
                            Paused · {pct}%
                          </span>
                        )}
                        {item.status === 'downloading' && (
                          <span className="rounded bg-[#1ed760]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#1ed760] shrink-0">
                            Downloading · {pct}%
                          </span>
                        )}
                        {item.status === 'error' && (
                          <span className="rounded bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 text-[10px] font-medium text-rose-300 shrink-0">
                            Error
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-zinc-400 truncate">
                        {item.track.artist}
                        {item.totalBytes > 0
                          ? ` · ${formatBytes(item.downloadedBytes)} / ${formatBytes(item.totalBytes)}`
                          : item.downloadedBytes > 0
                            ? ` · ${formatBytes(item.downloadedBytes)}`
                            : ''}
                        {item.track.duration > 0 ? ` · ${formatDuration(item.track.duration)}` : ''}
                      </p>

                      {(item.status === 'downloading' || item.status === 'partial') && (
                        <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className={`h-full transition-[width] ${
                              item.status === 'partial' ? 'bg-amber-400' : 'bg-[#1ed760]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.status === 'complete' && (
                        <button
                          type="button"
                          onClick={() => void playTrack(item.track)}
                          aria-label={`Play ${item.track.title}`}
                          className="p-2 rounded-full bg-[#1ed760] hover:bg-[#3be477] text-black cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                        </button>
                      )}

                      {item.status === 'downloading' && (
                        <button
                          type="button"
                          onClick={() => pauseDownload(item.trackId)}
                          aria-label={`Pause download ${item.track.title}`}
                          className="p-2 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-amber-300 cursor-pointer"
                        >
                          <Pause className="h-4 w-4" />
                        </button>
                      )}

                      {(item.status === 'partial' || item.status === 'error') && (
                        <button
                          type="button"
                          onClick={() => void startDownload(item.track)}
                          aria-label={`Resume download ${item.track.title}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#1ed760] hover:bg-[#3be477] text-black font-semibold text-xs px-3 py-1.5 cursor-pointer"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                          <span>Resume</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void removeDownload(item.trackId)}
                        aria-label={`Delete offline copy of ${item.track.title}`}
                        className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-white/5 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
