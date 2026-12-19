import type { EngineStatus, RepeatMode, TrackDTO } from '../types/track';
import { api, ApiError } from './api';
import { AudioGraph, EQ_FREQUENCIES, type DeckId } from './audioGraph';
import {
  getOfflineBlob,
  getUnavailableMap,
  markTrackUnavailable,
  recordRecentPlay,
  touchOfflineAccess,
} from './db/queries';
import { clamp } from './format';

class OfflineNotCachedError extends Error {
  constructor() {
    super('Track not downloaded for offline playback');
    this.name = 'OfflineNotCachedError';
  }
}

const PREFS_KEY = 'rishify_player_prefs_v1';
const MAX_RECOVERY_ATTEMPTS = 3;
const STALL_TIMEOUT_MS = 2500;

export interface PlayerPrefs {
  volume: number;
  muted: boolean;
  eqGains: number[];
  fadeSeconds: number;
  playbackRate: number;
}

export interface EngineSnapshot {
  queue: TrackDTO[];
  currentIndex: number;
  currentTrack: TrackDTO | null;
  status: EngineStatus;
  currentTime: number;
  duration: number;
  buffered: number;
  shuffle: boolean;
  repeat: RepeatMode;
  unavailableIds: Record<string, boolean>;
  volume: number;
  muted: boolean;
  eqGains: number[];
  fadeSeconds: number;
  playbackRate: number;
  errorToast: string | null;
  activeClient: string | null;
  activeItag: number | null;
  activeBitrate: number | null;
}

type Listener = (snapshot: EngineSnapshot) => void;

function loadPrefs(): PlayerPrefs {
  const fallback: PlayerPrefs = {
    volume: 0.85,
    muted: false,
    eqGains: new Array(EQ_FREQUENCIES.length).fill(0),
    fadeSeconds: 0,
    playbackRate: 1,
  };

  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PlayerPrefs>;
    return {
      volume: typeof parsed.volume === 'number' ? clamp(parsed.volume, 0, 1) : fallback.volume,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : fallback.muted,
      eqGains:
        Array.isArray(parsed.eqGains) && parsed.eqGains.length === EQ_FREQUENCIES.length
          ? parsed.eqGains.map((v) => clamp(Number(v) || 0, -12, 12))
          : fallback.eqGains,
      fadeSeconds:
        typeof parsed.fadeSeconds === 'number' ? clamp(parsed.fadeSeconds, 0, 12) : fallback.fadeSeconds,
      playbackRate:
        typeof parsed.playbackRate === 'number'
          ? clamp(parsed.playbackRate, 0.5, 2)
          : fallback.playbackRate,
    };
  } catch {
    return fallback;
  }
}

function savePrefs(prefs: PlayerPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota failures
  }
}

function createAudioElement(): HTMLAudioElement {
  const el = document.createElement('audio');
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  el.preservesPitch = true;
  return el;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Module-scoped singleton audio engine.
 * Components subscribe via Zustand store; never constructed inside React components.
 */
class AudioEngine {
  private readonly graph = new AudioGraph();
  private readonly decks: Record<DeckId, HTMLAudioElement> = {
    A: createAudioElement(),
    B: createAudioElement(),
  };

  private activeDeck: DeckId = 'A';
  private listeners = new Set<Listener>();
  private rafId: number | null = null;
  private stallTimer: number | null = null;
  private toastTimer: number | null = null;

  private queue: TrackDTO[] = [];
  private currentIndex = -1;
  private status: EngineStatus = 'idle';
  private currentTime = 0;
  private duration = 0;
  private buffered = 0;
  private shuffle = false;
  private repeat: RepeatMode = 'off';
  private unavailableIds: Record<string, boolean> = {};
  private prefs: PlayerPrefs = loadPrefs();

  private errorToast: string | null = null;
  private activeClient: string | null = null;
  private activeItag: number | null = null;
  private activeBitrate: number | null = null;

  private loadGeneration = 0;
  private recordedLoadGen = -1;
  private recoveryAttempts = 0;
  private lastRecoveryAt = -1;
  private recovering = false;
  private failedChainCount = 0;
  private deckObjectUrls: Partial<Record<DeckId, string>> = {};

  private preloadedNext: { index: number; trackId: string; streamUrl: string; client?: string; itag?: number; bitrate?: number; duration?: number } | null = null;
  private preloadingIndex: number | null = null;
  private crossfadingForIndex: number | null = null;

  constructor() {
    this.graph.setMasterVolume(this.prefs.volume, this.prefs.muted);
    this.graph.setEQGains(this.prefs.eqGains);
    this.applyPlaybackRate();

    this.bindDeckEvents('A', this.decks.A);
    this.bindDeckEvents('B', this.decks.B);

    if (typeof window !== 'undefined') {
      void getUnavailableMap().then((map) => {
        if (Object.keys(map).length > 0) {
          this.unavailableIds = { ...map, ...this.unavailableIds };
          this.emit();
        }
      });
      window.addEventListener('online', () => {
        if (this.recovering || this.status === 'errored') {
          const track = this.getCurrentTrack();
          if (track && !this.unavailableIds[track.id]) {
            void this.recoverActiveTrack();
          }
        }
      });
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): EngineSnapshot {
    return {
      queue: this.queue,
      currentIndex: this.currentIndex,
      currentTrack: this.getCurrentTrack(),
      status: this.status,
      currentTime: this.currentTime,
      duration: this.duration,
      buffered: this.buffered,
      shuffle: this.shuffle,
      repeat: this.repeat,
      unavailableIds: this.unavailableIds,
      volume: this.prefs.volume,
      muted: this.prefs.muted,
      eqGains: [...this.prefs.eqGains],
      fadeSeconds: this.prefs.fadeSeconds,
      playbackRate: this.prefs.playbackRate,
      errorToast: this.errorToast,
      activeClient: this.activeClient,
      activeItag: this.activeItag,
      activeBitrate: this.activeBitrate,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private getCurrentTrack(): TrackDTO | null {
    if (this.currentIndex < 0 || this.currentIndex >= this.queue.length) return null;
    return this.queue[this.currentIndex] ?? null;
  }

  private getActiveElement(): HTMLAudioElement {
    return this.decks[this.activeDeck];
  }

  private getStandbyDeckId(): DeckId {
    return this.activeDeck === 'A' ? 'B' : 'A';
  }

  private getStandbyElement(): HTMLAudioElement {
    return this.decks[this.getStandbyDeckId()];
  }

  private ensureGraphConnected(): void {
    this.graph.attachDecks(this.decks.A, this.decks.B);
    this.graph.setMasterVolume(this.prefs.volume, this.prefs.muted);
    this.graph.setEQGains(this.prefs.eqGains);
    this.decks.A.muted = this.prefs.muted;
    this.decks.B.muted = this.prefs.muted;
  }

  private applyPlaybackRate(): void {
    this.decks.A.playbackRate = this.prefs.playbackRate;
    this.decks.B.playbackRate = this.prefs.playbackRate;
    this.decks.A.preservesPitch = true;
    this.decks.B.preservesPitch = true;
  }

  private setToast(message: string | null): void {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.errorToast = message;
    if (message) {
      this.toastTimer = window.setTimeout(() => {
        this.errorToast = null;
        this.emit();
      }, 4500);
    }
    this.emit();
  }

  public clearError(): void {
    this.setToast(null);
  }

  private startRafLoop(): void {
    if (this.rafId !== null) return;
    const tick = () => {
      const el = this.getActiveElement();
      this.currentTime = el.currentTime || 0;
      if (Number.isFinite(el.duration) && el.duration > 0) {
        this.duration = el.duration;
      }
      if (el.buffered.length > 0) {
        this.buffered = el.buffered.end(el.buffered.length - 1);
      } else {
        this.buffered = 0;
      }

      if (this.recoveryAttempts > 0 && this.lastRecoveryAt >= 0 && this.currentTime >= this.lastRecoveryAt + 10) {
        this.recoveryAttempts = 0;
        this.lastRecoveryAt = -1;
      }

      this.checkPreloadAndCrossfade();
      this.emit();

      if (this.status === 'playing' || this.status === 'loading') {
        this.rafId = window.requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopRafLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private clearStallTimer(): void {
    if (this.stallTimer !== null) {
      window.clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
  }

  private armStallTimer(deck: DeckId): void {
    if (deck !== this.activeDeck) return;
    this.clearStallTimer();
    const gen = this.loadGeneration;
    this.stallTimer = window.setTimeout(() => {
      if (gen !== this.loadGeneration || deck !== this.activeDeck) return;
      const el = this.getActiveElement();
      if (!el.paused && el.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
        void this.recoverActiveTrack();
      }
    }, STALL_TIMEOUT_MS);
  }

  private bindDeckEvents(deck: DeckId, el: HTMLAudioElement): void {
    el.addEventListener('loadedmetadata', () => {
      if (deck !== this.activeDeck) return;
      if (Number.isFinite(el.duration) && el.duration > 0) {
        this.duration = el.duration;
      }
      this.emit();
    });

    el.addEventListener('canplay', () => {
      if (deck !== this.activeDeck) return;
      this.clearStallTimer();
      if (!el.paused && this.status === 'loading') {
        this.status = 'playing';
        if (this.lastRecoveryAt < 0) {
          this.recoveryAttempts = 0;
        }
        this.failedChainCount = 0;
        this.startRafLoop();
        this.emit();
      }
    });

    el.addEventListener('playing', () => {
      if (deck !== this.activeDeck) return;
      this.clearStallTimer();
      this.status = 'playing';
      if (this.lastRecoveryAt < 0) {
        this.recoveryAttempts = 0;
      }
      this.failedChainCount = 0;
      if (this.recordedLoadGen !== this.loadGeneration) {
        this.recordedLoadGen = this.loadGeneration;
        const activeTrack = this.getCurrentTrack();
        if (activeTrack) {
          void recordRecentPlay(activeTrack);
        }
      }
      this.startRafLoop();
      this.emit();
    });

    el.addEventListener('pause', () => {
      if (deck !== this.activeDeck) return;
      this.clearStallTimer();
      if (!el.ended && this.status === 'playing') {
        this.status = 'paused';
        this.stopRafLoop();
        this.emit();
      }
    });

    el.addEventListener('waiting', () => {
      if (deck !== this.activeDeck) return;
      if (!el.paused) {
        this.armStallTimer(deck);
      }
    });

    el.addEventListener('stalled', () => {
      if (deck !== this.activeDeck) return;
      if (!el.paused && el.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
        this.armStallTimer(deck);
      }
    });

    el.addEventListener('ended', () => {
      if (deck !== this.activeDeck) return;
      this.clearStallTimer();
      this.stopRafLoop();
      void this.handleTrackEnded();
    });

    el.addEventListener('error', () => {
      if (deck !== this.activeDeck) return;
      // Ignore empty src resets
      if (!el.getAttribute('src')) return;
      this.clearStallTimer();
      void this.recoverActiveTrack();
    });
  }

  public async playTrack(track: TrackDTO): Promise<void> {
    this.queue = [track];
    this.currentIndex = 0;
    this.failedChainCount = 0;
    this.preloadedNext = null;
    await this.loadAndPlayIndex(0);
  }

  public async playQueue(tracks: TrackDTO[], startIndex = 0): Promise<void> {
    if (tracks.length === 0) return;
    this.queue = [...tracks];
    this.failedChainCount = 0;
    this.preloadedNext = null;
    const safeIdx = clamp(startIndex, 0, tracks.length - 1);
    await this.loadAndPlayIndex(safeIdx);
  }

  public enqueue(track: TrackDTO): void {
    this.queue = [...this.queue, track];
    if (this.currentIndex === -1) {
      this.currentIndex = 0;
      void this.loadAndPlayIndex(0);
    } else {
      this.emit();
    }
  }

  public playNextInQueue(track: TrackDTO): void {
    if (this.queue.length === 0) {
      void this.playTrack(track);
      return;
    }
    const insertAt = this.currentIndex + 1;
    const nextQueue = [...this.queue];
    nextQueue.splice(insertAt, 0, track);
    this.queue = nextQueue;
    this.preloadedNext = null;
    this.emit();
  }

  public moveQueueItem(fromIndex: number, toIndex: number): void {
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= this.queue.length ||
      toIndex >= this.queue.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    const nextQueue = [...this.queue];
    const [moved] = nextQueue.splice(fromIndex, 1);
    nextQueue.splice(toIndex, 0, moved);

    if (this.currentIndex === fromIndex) {
      this.currentIndex = toIndex;
    } else if (fromIndex < this.currentIndex && toIndex >= this.currentIndex) {
      this.currentIndex -= 1;
    } else if (fromIndex > this.currentIndex && toIndex <= this.currentIndex) {
      this.currentIndex += 1;
    }

    this.queue = nextQueue;
    this.preloadedNext = null;
    this.emit();
  }

  public removeFromQueue(index: number): void {
    if (index < 0 || index >= this.queue.length) return;
    const nextQueue = [...this.queue];
    nextQueue.splice(index, 1);
    this.preloadedNext = null;

    if (nextQueue.length === 0) {
      this.clearQueue();
      return;
    }

    if (index < this.currentIndex) {
      this.currentIndex -= 1;
      this.queue = nextQueue;
      this.emit();
      return;
    }

    if (index === this.currentIndex) {
      this.queue = nextQueue;
      const nextIdx = Math.min(index, nextQueue.length - 1);
      void this.loadAndPlayIndex(nextIdx);
      return;
    }

    this.queue = nextQueue;
    this.emit();
  }

  private revokeDeckObjectUrl(deck: DeckId): void {
    const existing = this.deckObjectUrls[deck];
    if (existing) {
      URL.revokeObjectURL(existing);
      delete this.deckObjectUrls[deck];
    }
  }

  public clearQueue(): void {
    this.loadGeneration += 1;
    this.clearStallTimer();
    this.stopRafLoop();
    for (const deckId of ['A', 'B'] as const) {
      const deck = this.decks[deckId];
      deck.pause();
      deck.removeAttribute('src');
      deck.load();
      this.revokeDeckObjectUrl(deckId);
    }
    this.queue = [];
    this.currentIndex = -1;
    this.status = 'idle';
    this.currentTime = 0;
    this.duration = 0;
    this.buffered = 0;
    this.preloadedNext = null;
    this.activeClient = null;
    this.activeItag = null;
    this.activeBitrate = null;
    this.emit();
  }

  public async jumpToQueueIndex(index: number): Promise<void> {
    if (index < 0 || index >= this.queue.length) return;
    this.failedChainCount = 0;
    await this.loadAndPlayIndex(index);
  }

  public setTrackUnavailable(track: TrackDTO, unavailable = true): void {
    const nextMap = { ...this.unavailableIds };
    if (unavailable) {
      nextMap[track.id] = true;
    } else {
      delete nextMap[track.id];
    }
    this.unavailableIds = nextMap;
    this.queue = this.queue.map((t) => (t.id === track.id ? { ...t, unavailable } : t));
    void markTrackUnavailable(track.id, unavailable, track);
    this.emit();
  }

  public async togglePlay(): Promise<void> {
    if (this.status === 'playing' || this.status === 'loading') {
      this.pause();
    } else if (this.status === 'paused') {
      await this.resume();
    } else if (this.status === 'ended' && this.queue.length > 0) {
      await this.loadAndPlayIndex(0);
    } else if (this.status === 'errored' && this.currentIndex >= 0) {
      this.recoveryAttempts = 0;
      await this.loadAndPlayIndex(this.currentIndex);
    }
  }

  public pause(): void {
    const el = this.getActiveElement();
    el.pause();
    this.clearStallTimer();
    this.stopRafLoop();
    if (this.status === 'playing' || this.status === 'loading') {
      this.status = 'paused';
      this.emit();
    }
  }

  public async resume(): Promise<void> {
    const el = this.getActiveElement();
    if (!el.getAttribute('src')) {
      if (this.currentIndex >= 0) {
        await this.loadAndPlayIndex(this.currentIndex);
      }
      return;
    }

    this.ensureGraphConnected();
    await this.graph.resume();
    try {
      await el.play();
      this.status = 'playing';
      this.startRafLoop();
      this.emit();
    } catch {
      await this.recoverActiveTrack();
    }
  }

  public seek(seconds: number): void {
    const el = this.getActiveElement();
    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : this.duration;
    const target = clamp(seconds, 0, maxDur || 0);
    if (el.readyState >= HTMLMediaElement.HAVE_METADATA) {
      el.currentTime = target;
    }
    this.currentTime = target;
    this.emit();
  }

  public async next(): Promise<void> {
    const nextIdx = this.computeNextIndex(true);
    if (nextIdx === null) {
      this.stopAtEnd();
      return;
    }
    this.failedChainCount = 0;
    await this.loadAndPlayIndex(nextIdx);
  }

  public async prev(): Promise<void> {
    const el = this.getActiveElement();
    if ((el.currentTime || this.currentTime) > 3) {
      this.seek(0);
      return;
    }
    if (this.queue.length === 0) return;

    let prevIdx = this.currentIndex - 1;
    if (prevIdx < 0) {
      prevIdx = this.repeat === 'all' ? this.queue.length - 1 : 0;
    }
    this.failedChainCount = 0;
    await this.loadAndPlayIndex(prevIdx);
  }

  public setVolume(volume: number): void {
    this.prefs = { ...this.prefs, volume: clamp(volume, 0, 1), muted: volume > 0 ? false : this.prefs.muted };
    this.graph.setMasterVolume(this.prefs.volume, this.prefs.muted);
    this.decks.A.muted = this.prefs.muted;
    this.decks.B.muted = this.prefs.muted;
    savePrefs(this.prefs);
    this.emit();
  }

  public toggleMute(): void {
    this.prefs = { ...this.prefs, muted: !this.prefs.muted };
    this.graph.setMasterVolume(this.prefs.volume, this.prefs.muted);
    this.decks.A.muted = this.prefs.muted;
    this.decks.B.muted = this.prefs.muted;
    savePrefs(this.prefs);
    this.emit();
  }

  public setRepeat(mode: RepeatMode): void {
    this.repeat = mode;
    this.emit();
  }

  public cycleRepeat(): void {
    const order: RepeatMode[] = ['off', 'all', 'one'];
    const idx = order.indexOf(this.repeat);
    this.repeat = order[(idx + 1) % order.length];
    this.emit();
  }

  public toggleShuffle(): void {
    this.shuffle = !this.shuffle;
    this.preloadedNext = null;
    this.emit();
  }

  public setEQGains(gains: number[]): void {
    const next = EQ_FREQUENCIES.map((_, i) => clamp(gains[i] ?? 0, -12, 12));
    this.prefs = { ...this.prefs, eqGains: next };
    this.graph.setEQGains(next);
    savePrefs(this.prefs);
    this.emit();
  }

  public setFadeSeconds(seconds: number): void {
    this.prefs = { ...this.prefs, fadeSeconds: clamp(seconds, 0, 12) };
    savePrefs(this.prefs);
    this.emit();
  }

  public setPlaybackRate(rate: number): void {
    this.prefs = { ...this.prefs, playbackRate: clamp(rate, 0.5, 2) };
    this.applyPlaybackRate();
    savePrefs(this.prefs);
    this.emit();
  }

  public getAnalyser(): AnalyserNode | null {
    return this.graph.getAnalyser();
  }

  private computeNextIndex(manualAdvance = false): number | null {
    if (this.queue.length === 0) return null;
    if (!manualAdvance && this.repeat === 'one') return this.currentIndex;

    if (this.shuffle && this.queue.length > 1) {
      const candidates = this.queue
        .map((t, i) => ({ t, i }))
        .filter(({ t, i }) => i !== this.currentIndex && !this.unavailableIds[t.id]);
      if (candidates.length > 0) {
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        return pick.i;
      }
    }

    const nextIdx = this.currentIndex + 1;
    if (nextIdx < this.queue.length) return nextIdx;
    if (this.repeat === 'all') return 0;
    return null;
  }

  private stopAtEnd(): void {
    this.stopRafLoop();
    this.clearStallTimer();
    this.status = 'ended';
    this.currentTime = this.duration;
    this.emit();
  }

  private async handleTrackEnded(): Promise<void> {
    if (this.repeat === 'one') {
      this.seek(0);
      await this.resume();
      return;
    }

    const nextIdx = this.computeNextIndex(false);
    if (nextIdx === null) {
      this.stopAtEnd();
      return;
    }

    await this.loadAndPlayIndex(nextIdx);
  }

  private async resolvePlayableSource(
    videoId: string,
    options?: { fresh?: boolean; excludeClients?: string[]; preferMuxed?: boolean },
  ): Promise<{
    streamUrl: string;
    mime: string;
    bitrate: number;
    itag: number;
    duration?: number;
    client?: string;
    isObjectUrl?: boolean;
  }> {
    const offline = await getOfflineBlob(videoId);
    if (offline) {
      void touchOfflineAccess(videoId);
      return {
        streamUrl: URL.createObjectURL(offline.blob),
        mime: offline.mime,
        bitrate: 0,
        itag: 0,
        client: 'offline',
        isObjectUrl: true,
      };
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new OfflineNotCachedError();
    }

    return this.resolveWithBackoff(videoId, options);
  }

  private async resolveWithBackoff(
    videoId: string,
    options?: { fresh?: boolean; excludeClients?: string[]; preferMuxed?: boolean },
  ) {
    const backoffs = [200, 400, 800];
    for (let attempt = 0; attempt <= backoffs.length; attempt++) {
      try {
        return await api.resolveStream(videoId, 'audio', options);
      } catch (err) {
        if (err instanceof ApiError && err.status === 429 && attempt < backoffs.length) {
          await delay(backoffs[attempt]);
          continue;
        }
        throw err;
      }
    }
    throw new Error('Resolve exhausted retries');
  }

  private async loadAndPlayIndex(index: number, seekToSeconds = 0): Promise<void> {
    const track = this.queue[index];
    if (!track) return;

    this.loadGeneration += 1;
    const gen = this.loadGeneration;
    this.clearStallTimer();
    this.stopRafLoop();

    // Stop active deck cleanly
    const outgoingEl = this.getActiveElement();
    outgoingEl.pause();
    outgoingEl.removeAttribute('src');
    outgoingEl.load();
    this.revokeDeckObjectUrl(this.activeDeck);

    this.currentIndex = index;
    this.currentTime = seekToSeconds;
    this.duration = track.duration || 0;
    this.buffered = 0;
    this.recoveryAttempts = 0;
    this.lastRecoveryAt = -1;
    this.recovering = false;
    this.crossfadingForIndex = null;
    this.activeClient = null;
    this.activeItag = null;
    this.activeBitrate = null;

    this.ensureGraphConnected();
    await this.graph.resume();

    // Use preloaded stream if available for this index
    if (this.preloadedNext && this.preloadedNext.index === index && this.preloadedNext.trackId === track.id) {
      const pre = this.preloadedNext;
      this.preloadedNext = null;
      const standbyId = this.getStandbyDeckId();
      const standbyEl = this.decks[standbyId];
      this.activeDeck = standbyId;
      this.graph.setDeckGain(this.activeDeck, 1, 0);
      this.graph.setDeckGain(this.getStandbyDeckId(), 0, 0);

      this.activeClient = pre.client ?? null;
      this.activeItag = pre.itag ?? null;
      this.activeBitrate = pre.bitrate ?? null;
      if (pre.duration) this.duration = pre.duration;

      this.status = 'loading';
      this.emit();

      try {
        if (seekToSeconds > 0 && standbyEl.readyState >= HTMLMediaElement.HAVE_METADATA) {
          standbyEl.currentTime = seekToSeconds;
        }
        await standbyEl.play();
        if (gen !== this.loadGeneration) return;
        this.status = 'playing';
        this.recordedLoadGen = gen;
        void recordRecentPlay(track);
        this.startRafLoop();
        this.emit();
        return;
      } catch {
        // Fall through to normal resolve
      }
    }

    this.status = 'resolving';
    this.emit();

    try {
      const resolved = await this.resolvePlayableSource(track.id);
      if (gen !== this.loadGeneration) {
        if (resolved.isObjectUrl) URL.revokeObjectURL(resolved.streamUrl);
        return;
      }

      this.activeClient = resolved.client ?? null;
      this.activeItag = resolved.itag;
      this.activeBitrate = resolved.bitrate;
      if (resolved.duration && resolved.duration > 0) {
        this.duration = resolved.duration;
      }

      await this.playResolvedOnActiveDeck(
        resolved.streamUrl,
        seekToSeconds,
        gen,
        resolved.isObjectUrl,
      );
    } catch (err) {
      if (gen !== this.loadGeneration) return;

      if (err instanceof OfflineNotCachedError) {
        this.setToast(`Offline: "${track.title}" is not downloaded`);
        const nextIdx = this.findNextOfflinePlayable(index);
        if (nextIdx !== null) {
          void this.loadAndPlayIndex(nextIdx);
        } else {
          this.status = 'errored';
          this.emit();
        }
        return;
      }

      if (err instanceof ApiError && err.status === 429) {
        this.setToast('YouTube rate limit hit (429). Retrying shortly.');
        this.status = 'errored';
        this.emit();
        return;
      }

      if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
        this.markUnavailableAndSkip(track, err.message);
        return;
      }

      await this.recoverActiveTrack();
    }
  }

  private findNextOfflinePlayable(fromIndex: number): number | null {
    // Only skip ahead if queue has other tracks that might be cached; caller checks offline blob
    if (this.queue.length <= 1) return null;
    const next = fromIndex + 1;
    if (next < this.queue.length) return next;
    return null;
  }

  private async playResolvedOnActiveDeck(
    streamUrl: string,
    seekToSeconds: number,
    gen: number,
    isObjectUrl = false,
  ): Promise<void> {
    const el = this.getActiveElement();
    this.graph.setDeckGain(this.activeDeck, 1, 0);
    this.graph.setDeckGain(this.getStandbyDeckId(), 0, 0);

    this.status = 'loading';
    this.emit();

    this.revokeDeckObjectUrl(this.activeDeck);
    if (isObjectUrl) {
      this.deckObjectUrls[this.activeDeck] = streamUrl;
    }

    el.src = streamUrl;
    el.playbackRate = this.prefs.playbackRate;
    el.preservesPitch = true;

    if (seekToSeconds > 0) {
      await new Promise<void>((resolve) => {
        const onMeta = () => {
          el.removeEventListener('loadedmetadata', onMeta);
          el.removeEventListener('error', onErr);
          const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : seekToSeconds;
          el.currentTime = clamp(seekToSeconds, 0, maxDur);
          resolve();
        };
        const onErr = () => {
          el.removeEventListener('loadedmetadata', onMeta);
          el.removeEventListener('error', onErr);
          resolve();
        };
        el.addEventListener('loadedmetadata', onMeta, { once: true });
        el.addEventListener('error', onErr, { once: true });
        el.load();
      });
    } else {
      el.load();
    }

    if (gen !== this.loadGeneration) return;

    try {
      await el.play();
      if (gen !== this.loadGeneration) return;
      this.status = 'playing';
      if (this.lastRecoveryAt < 0) {
        this.recoveryAttempts = 0;
      }
      this.failedChainCount = 0;
      if (this.recordedLoadGen !== gen) {
        this.recordedLoadGen = gen;
        const activeTrack = this.getCurrentTrack();
        if (activeTrack) {
          void recordRecentPlay(activeTrack);
        }
      }
      this.startRafLoop();
      this.emit();
    } catch {
      if (gen !== this.loadGeneration) return;
      await this.recoverActiveTrack();
    }
  }

  private async recoverActiveTrack(): Promise<void> {
    const track = this.getCurrentTrack();
    if (!track || this.recovering) return;

    this.recovering = true;
    const gen = this.loadGeneration;
    const el = this.getActiveElement();
    const resumeAt = Math.max(0, (el.currentTime || this.currentTime || 0) - 1);
    this.lastRecoveryAt = resumeAt;

    this.recoveryAttempts += 1;
    if (this.recoveryAttempts > MAX_RECOVERY_ATTEMPTS) {
      this.recovering = false;
      this.markUnavailableAndSkip(track, `Track unavailable after ${MAX_RECOVERY_ATTEMPTS} attempts`);
      return;
    }

    this.status = 'resolving';
    this.setToast(`Recovering stream (${this.recoveryAttempts}/${MAX_RECOVERY_ATTEMPTS})...`);
    this.emit();

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await new Promise<void>((resolve) => {
          const onOnline = () => {
            window.removeEventListener('online', onOnline);
            resolve();
          };
          window.addEventListener('online', onOnline, { once: true });
          window.setTimeout(() => {
            window.removeEventListener('online', onOnline);
            resolve();
          }, 15_000);
        });
      } else {
        await delay(400 * this.recoveryAttempts);
      }

      if (gen !== this.loadGeneration) {
        this.recovering = false;
        return;
      }

      const excludeClients =
        this.recoveryAttempts >= 2 && this.activeClient ? [this.activeClient] : undefined;
      const resolved = await this.resolvePlayableSource(track.id, {
        fresh: true,
        preferMuxed: true,
        excludeClients,
      });
      if (gen !== this.loadGeneration) {
        if (resolved.isObjectUrl) URL.revokeObjectURL(resolved.streamUrl);
        this.recovering = false;
        return;
      }

      this.activeClient = resolved.client ?? null;
      this.activeItag = resolved.itag;
      this.activeBitrate = resolved.bitrate;
      this.recovering = false;
      await this.playResolvedOnActiveDeck(
        resolved.streamUrl,
        resumeAt,
        gen,
        resolved.isObjectUrl,
      );
    } catch (err) {
      this.recovering = false;
      if (gen !== this.loadGeneration) return;

      if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
        this.markUnavailableAndSkip(track, err.message);
        return;
      }
      await this.recoverActiveTrack();
    }
  }

  private markUnavailableAndSkip(track: TrackDTO, reason: string): void {
    console.warn(`[Rishify] Track unavailable (${track.id}): ${reason}`);
    this.unavailableIds = { ...this.unavailableIds, [track.id]: true };
    this.queue = this.queue.map((t) => (t.id === track.id ? { ...t, unavailable: true } : t));
    void markTrackUnavailable(track.id, true, track);
    this.failedChainCount += 1;
    this.setToast(`Skipped "${track.title}" (unavailable)`);

    // Prevent infinite loop if every track in queue is dead
    if (this.failedChainCount >= this.queue.length) {
      this.stopRafLoop();
      this.clearStallTimer();
      this.status = 'errored';
      this.setToast('No playable tracks left in queue');
      this.emit();
      return;
    }

    const nextIdx = this.computeNextIndex(true);
    if (nextIdx === null) {
      this.stopRafLoop();
      this.status = 'errored';
      this.emit();
      return;
    }

    void this.loadAndPlayIndex(nextIdx);
  }

  private checkPreloadAndCrossfade(): void {
    if (this.status !== 'playing' || this.duration <= 0) return;
    const remaining = this.duration - this.currentTime;
    const fade = this.prefs.fadeSeconds;
    const preloadWindow = Math.max(8, fade + 3);

    if (remaining <= preloadWindow) {
      const nextIdx = this.computeNextIndex(false);
      if (nextIdx !== null && nextIdx !== this.currentIndex) {
        const nextTrack = this.queue[nextIdx];
        if (
          nextTrack &&
          !this.unavailableIds[nextTrack.id] &&
          this.preloadedNext?.index !== nextIdx &&
          this.preloadingIndex !== nextIdx
        ) {
          void this.preloadIndex(nextIdx);
        }

        // Trigger crossfade when fade > 0 and preloaded track is ready
        if (
          fade > 0 &&
          remaining <= fade &&
          this.preloadedNext?.index === nextIdx &&
          this.crossfadingForIndex !== nextIdx
        ) {
          this.crossfadingForIndex = nextIdx;
          void this.executeCrossfade(nextIdx, fade);
        }
      }
    }
  }

  private async preloadIndex(nextIdx: number): Promise<void> {
    const nextTrack = this.queue[nextIdx];
    if (!nextTrack) return;
    this.preloadingIndex = nextIdx;
    try {
      const resolved = await this.resolvePlayableSource(nextTrack.id);
      const standbyId = this.getStandbyDeckId();
      const standby = this.decks[standbyId];
      this.revokeDeckObjectUrl(standbyId);
      if (resolved.isObjectUrl) {
        this.deckObjectUrls[standbyId] = resolved.streamUrl;
      }
      standby.src = resolved.streamUrl;
      standby.playbackRate = this.prefs.playbackRate;
      standby.preservesPitch = true;
      standby.load();
      this.preloadedNext = {
        index: nextIdx,
        trackId: nextTrack.id,
        streamUrl: resolved.streamUrl,
        client: resolved.client,
        itag: resolved.itag,
        bitrate: resolved.bitrate,
        duration: resolved.duration,
      };
    } catch {
      // Preload failure is non-fatal; normal resolve runs on advance
    } finally {
      if (this.preloadingIndex === nextIdx) {
        this.preloadingIndex = null;
      }
    }
  }

  private async executeCrossfade(nextIdx: number, fadeSec: number): Promise<void> {
    const nextTrack = this.queue[nextIdx];
    const pre = this.preloadedNext;
    if (!nextTrack || !pre || pre.index !== nextIdx) return;

    const outgoingId = this.activeDeck;
    const incomingId = this.getStandbyDeckId();
    const outgoingEl = this.decks[outgoingId];
    const incomingEl = this.decks[incomingId];

    this.preloadedNext = null;
    this.loadGeneration += 1;
    this.activeDeck = incomingId;
    this.currentIndex = nextIdx;
    this.currentTime = 0;
    this.duration = pre.duration || nextTrack.duration || 0;
    this.activeClient = pre.client ?? null;
    this.activeItag = pre.itag ?? null;
    this.activeBitrate = pre.bitrate ?? null;

    this.graph.setDeckGain(incomingId, 0, 0);
    this.graph.setDeckGain(outgoingId, 1, 0);

    try {
      await incomingEl.play();
      this.recordedLoadGen = this.loadGeneration;
      void recordRecentPlay(nextTrack);
      this.graph.setDeckGain(incomingId, 1, fadeSec);
      this.graph.setDeckGain(outgoingId, 0, fadeSec);
      window.setTimeout(() => {
        if (this.activeDeck !== outgoingId) {
          outgoingEl.pause();
          outgoingEl.removeAttribute('src');
          outgoingEl.load();
          this.revokeDeckObjectUrl(outgoingId);
        }
      }, fadeSec * 1000 + 100);
      this.emit();
    } catch {
      this.activeDeck = outgoingId;
    }
  }
}

export const audioEngine = new AudioEngine();
