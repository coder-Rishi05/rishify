import { create } from 'zustand';
import { audioEngine, type EngineSnapshot } from '../lib/engine';
import type { RepeatMode, TrackDTO } from '../types/track';

interface PlayerStore extends EngineSnapshot {
  playTrack: (track: TrackDTO) => Promise<void>;
  playQueue: (tracks: TrackDTO[], startIndex?: number) => Promise<void>;
  enqueue: (track: TrackDTO) => void;
  playNextInQueue: (track: TrackDTO) => void;
  moveQueueItem: (fromIndex: number, toIndex: number) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  jumpToQueueIndex: (index: number) => Promise<void>;
  setTrackUnavailable: (track: TrackDTO, unavailable?: boolean) => void;
  togglePlay: () => Promise<void>;
  pause: () => void;
  resume: () => Promise<void>;
  seek: (seconds: number) => void;
  next: () => Promise<void>;
  prev: () => Promise<void>;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setRepeat: (mode: RepeatMode) => void;
  cycleRepeat: () => void;
  toggleShuffle: () => void;
  setEQGains: (gains: number[]) => void;
  setFadeSeconds: (seconds: number) => void;
  setPlaybackRate: (rate: number) => void;
  clearError: () => void;
}

export const usePlayerStore = create<PlayerStore>(() => ({
  ...audioEngine.getSnapshot(),
  playTrack: (track) => audioEngine.playTrack(track),
  playQueue: (tracks, startIndex) => audioEngine.playQueue(tracks, startIndex),
  enqueue: (track) => audioEngine.enqueue(track),
  playNextInQueue: (track) => audioEngine.playNextInQueue(track),
  moveQueueItem: (fromIndex, toIndex) => audioEngine.moveQueueItem(fromIndex, toIndex),
  removeFromQueue: (index) => audioEngine.removeFromQueue(index),
  clearQueue: () => audioEngine.clearQueue(),
  jumpToQueueIndex: (index) => audioEngine.jumpToQueueIndex(index),
  setTrackUnavailable: (track, unavailable) => audioEngine.setTrackUnavailable(track, unavailable),
  togglePlay: () => audioEngine.togglePlay(),
  pause: () => audioEngine.pause(),
  resume: () => audioEngine.resume(),
  seek: (seconds) => audioEngine.seek(seconds),
  next: () => audioEngine.next(),
  prev: () => audioEngine.prev(),
  setVolume: (volume) => audioEngine.setVolume(volume),
  toggleMute: () => audioEngine.toggleMute(),
  setRepeat: (mode) => audioEngine.setRepeat(mode),
  cycleRepeat: () => audioEngine.cycleRepeat(),
  toggleShuffle: () => audioEngine.toggleShuffle(),
  setEQGains: (gains) => audioEngine.setEQGains(gains),
  setFadeSeconds: (seconds) => audioEngine.setFadeSeconds(seconds),
  setPlaybackRate: (rate) => audioEngine.setPlaybackRate(rate),
  clearError: () => audioEngine.clearError(),
}));

audioEngine.subscribe((snapshot) => {
  usePlayerStore.setState(snapshot);
});
