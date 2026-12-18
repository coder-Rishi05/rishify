import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownToLine,
  ArrowLeft,
  Check,
  Edit3,
  ListMusic,
  ListPlus,
  Play,
  Plus,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { TrackRow } from '../components/track/TrackRow';
import {
  addTrackToPlaylist,
  deletePlaylist,
  moveTrackInPlaylist,
  removeTrackFromPlaylist,
  renamePlaylist,
} from '../lib/db/queries';
import { db } from '../lib/db/schema';
import { formatDuration } from '../lib/format';
import { useOfflineStore } from '../store/offline';
import { usePlayerStore } from '../store/player';

export function Playlist() {
  const { id } = useParams();
  const navigate = useNavigate();
  const playlistId = Number(id);
  const isValidId = Number.isInteger(playlistId) && playlistId > 0;

  const playlist = useLiveQuery(
    () => (isValidId ? db.playlists.get(playlistId) : undefined),
    [playlistId, isValidId],
  );

  const {
    currentTrack,
    status,
    unavailableIds,
    playQueue,
    playNextInQueue,
    enqueue,
    toggleShuffle,
  } = usePlayerStore();
  const { startDownload } = useOfflineStore();

  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [quickTrackId, setQuickTrackId] = useState('');
  const [quickTrackTitle, setQuickTrackTitle] = useState('');

  if (!isValidId || playlist === undefined) {
    return (
      <div className="space-y-4">
        <Link
          to="/library"
          className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Library</span>
        </Link>
        {playlist === undefined && isValidId ? (
          <div className="rounded-xl border border-white/10 bg-[#141414] p-8 text-sm text-zinc-400">
            Loading playlist or playlist not found...
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-[#141414] p-8 text-sm text-zinc-400">
            Playlist not found.
          </div>
        )}
      </div>
    );
  }

  const totalSeconds = playlist.tracks.reduce((acc, t) => acc + (t.duration || 0), 0);
  const isPlaying = status === 'playing';
  const coverArt = playlist.tracks.find((t) => t.artwork)?.artwork;

  const handleRename = async (e: FormEvent) => {
    e.preventDefault();
    if (draftName.trim()) {
      await renamePlaylist(playlistId, draftName.trim());
    }
    setEditingName(false);
  };

  const handleAddById = async (e: FormEvent) => {
    e.preventDefault();
    const vid = quickTrackId.trim();
    if (!vid) return;
    await addTrackToPlaylist(playlistId, {
      id: vid,
      title: quickTrackTitle.trim() || `Track ${vid}`,
      artist: 'YouTube Stream',
      artistId: 'manual',
      artwork: `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`,
      duration: 0,
      kind: 'song',
      unavailable: Boolean(unavailableIds[vid]),
    });
    setQuickTrackId('');
    setQuickTrackTitle('');
  };

  const handleDelete = async () => {
    await deletePlaylist(playlistId);
    navigate('/library');
  };

  return (
    <div className="space-y-6">
      <Link
        to="/library"
        className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Library</span>
      </Link>

      {/* Playlist Header */}
      <section className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#161a17] to-[#0d0d0f] p-6 flex flex-col sm:flex-row gap-6 items-start sm:items-end">
        <div className="h-36 w-36 rounded-xl overflow-hidden bg-zinc-900 border border-white/10 shrink-0 flex items-center justify-center">
          {coverArt ? (
            <img
              src={coverArt}
              alt={playlist.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <ListMusic className="h-12 w-12 text-zinc-700" />
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <span className="text-[11px] font-semibold uppercase tracking-widest text-[#1ed760]">
            Local Playlist
          </span>

          {editingName ? (
            <form onSubmit={handleRename} className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                className="rounded-xl bg-[#0a0a0a] border border-white/20 px-3 py-1.5 text-xl font-bold text-white focus:outline-none focus:border-[#1ed760]"
              />
              <button
                type="submit"
                aria-label="Save playlist name"
                className="p-2 rounded-lg bg-[#1ed760] text-black cursor-pointer"
              >
                <Check className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-white truncate">
                {playlist.name}
              </h1>
              <button
                type="button"
                aria-label="Rename playlist"
                onClick={() => {
                  setDraftName(playlist.name);
                  setEditingName(true);
                }}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <Edit3 className="h-4 w-4" />
              </button>
            </div>
          )}

          {playlist.description && (
            <p className="text-xs text-zinc-400">{playlist.description}</p>
          )}

          <p className="text-xs text-zinc-400">
            {playlist.tracks.length} {playlist.tracks.length === 1 ? 'track' : 'tracks'}
            {totalSeconds > 0 ? ` · ${formatDuration(totalSeconds)}` : ''}
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => void playQueue(playlist.tracks, 0)}
              className="inline-flex items-center gap-2 rounded-full bg-[#1ed760] hover:bg-[#3be477] disabled:opacity-40 text-black font-semibold text-xs px-5 py-2 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Play</span>
            </button>

            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => {
                toggleShuffle();
                void playQueue(playlist.tracks, 0);
              }}
              className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-40 text-xs text-zinc-200 px-4 py-2 cursor-pointer"
            >
              <Shuffle className="h-3.5 w-3.5" />
              <span>Shuffle</span>
            </button>

            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => {
                for (const t of playlist.tracks) enqueue(t);
              }}
              className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-40 text-xs text-zinc-200 px-4 py-2 cursor-pointer"
            >
              <ListPlus className="h-3.5 w-3.5" />
              <span>Queue All</span>
            </button>

            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => {
                for (const t of playlist.tracks) {
                  if (!t.unavailable && !unavailableIds[t.id]) {
                    void startDownload(t);
                  }
                }
              }}
              className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-40 text-xs text-zinc-200 px-4 py-2 cursor-pointer"
            >
              <ArrowDownToLine className="h-3.5 w-3.5 text-[#1ed760]" />
              <span>Download All</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDelete()}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/20 bg-rose-500/10 hover:bg-rose-500/20 text-xs text-rose-300 px-3.5 py-2 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      </section>

      {/* Tracks */}
      {playlist.tracks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#141414]/60 p-8 text-center space-y-2">
          <p className="text-sm text-zinc-300">This playlist has no tracks yet.</p>
          <p className="text-xs text-zinc-500">
            Use the menu on any Search result or add a track by video ID below.
          </p>
        </div>
      ) : (
        <div role="listbox" aria-label="Playlist tracks" className="space-y-0.5">
          {playlist.tracks.map((track, idx) => {
            const resolvedTrack = unavailableIds[track.id]
              ? { ...track, unavailable: true }
              : track;
            return (
              <TrackRow
                key={`${track.id}-${idx}`}
                item={resolvedTrack}
                index={idx}
                isActive={currentTrack?.id === track.id}
                isPlaying={isPlaying}
                onPlay={(_t, i) => void playQueue(playlist.tracks, i)}
                onPlayNext={playNextInQueue}
                onEnqueue={enqueue}
                onMoveUp={
                  idx > 0
                    ? () => void moveTrackInPlaylist(playlistId, idx, idx - 1)
                    : undefined
                }
                onMoveDown={
                  idx < playlist.tracks.length - 1
                    ? () => void moveTrackInPlaylist(playlistId, idx, idx + 1)
                    : undefined
                }
                onRemoveFromPlaylist={() => void removeTrackFromPlaylist(playlistId, idx)}
              />
            );
          })}
        </div>
      )}

      {/* Quick Add by Video ID */}
      <form
        onSubmit={handleAddById}
        className="rounded-xl border border-white/10 bg-[#111113] p-4 flex flex-wrap items-center gap-2.5"
      >
        <span className="text-xs text-zinc-400 mr-1">Add by ID:</span>
        <input
          id="playlist-add-video-id"
          name="videoId"
          type="text"
          value={quickTrackId}
          onChange={(e) => setQuickTrackId(e.target.value)}
          placeholder="Video ID (e.g. dQw4w9WgXcQ)"
          className="rounded-lg bg-[#0a0a0a] border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#1ed760] w-48"
        />
        <input
          id="playlist-add-title"
          name="title"
          type="text"
          value={quickTrackTitle}
          onChange={(e) => setQuickTrackTitle(e.target.value)}
          placeholder="Optional title"
          className="rounded-lg bg-[#0a0a0a] border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#1ed760] w-44"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 text-[#1ed760]" />
          <span>Add Snapshot</span>
        </button>
      </form>
    </div>
  );
}
