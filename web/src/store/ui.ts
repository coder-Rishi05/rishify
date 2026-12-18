import { create } from 'zustand';
import {
  api,
  ApiError,
  clearStoredPassphrase,
  getStoredPassphrase,
  setStoredPassphrase,
  type HealthResponse,
} from '../lib/api';

type AuthStatus = 'checking' | 'locked' | 'authenticated';

interface UiState {
  authStatus: AuthStatus;
  authError: string | null;
  oauthEnabled: boolean;
  isOnline: boolean;
  queueOpen: boolean;
  health: HealthResponse | null;
  initAuth: () => Promise<void>;
  unlock: (passphrase: string) => Promise<boolean>;
  lock: () => void;
  refreshHealth: () => Promise<void>;
  setOnline: (online: boolean) => void;
  setQueueOpen: (open: boolean) => void;
  toggleQueueOpen: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  authStatus: getStoredPassphrase() ? 'checking' : 'locked',
  authError: null,
  oauthEnabled: false,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  queueOpen: false,
  health: null,

  initAuth: async () => {
    const token = getStoredPassphrase();
    if (!token) {
      set({ authStatus: 'locked', authError: null });
      return;
    }

    // If already offline on reload, trust locally saved passphrase so Dexie Library works offline
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      set({ authStatus: 'authenticated', isOnline: false, authError: null });
      return;
    }

    set({ authStatus: 'checking', authError: null });
    try {
      const res = await api.verifyAuth();
      set({ authStatus: 'authenticated', oauthEnabled: res.oauthEnabled, authError: null });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredPassphrase();
        set({ authStatus: 'locked', authError: 'Saved passphrase was rejected.' });
      } else {
        // Network failure/offline: keep local session unlocked so offline Library remains accessible
        set({ authStatus: 'authenticated', authError: null });
      }
    }
  },

  unlock: async (passphrase: string) => {
    const trimmed = passphrase.trim();
    if (!trimmed) {
      set({ authError: 'Enter your passphrase.' });
      return false;
    }

    setStoredPassphrase(trimmed);
    set({ authStatus: 'checking', authError: null });
    try {
      const res = await api.verifyAuth();
      set({ authStatus: 'authenticated', oauthEnabled: res.oauthEnabled, authError: null });
      return true;
    } catch (err) {
      clearStoredPassphrase();
      const message =
        err instanceof ApiError && err.status === 401
          ? 'Incorrect passphrase.'
          : err instanceof Error
            ? err.message
            : 'Verification failed.';
      set({ authStatus: 'locked', authError: message });
      return false;
    }
  },

  lock: () => {
    clearStoredPassphrase();
    set({ authStatus: 'locked', authError: null });
  },

  refreshHealth: async () => {
    try {
      const health = await api.checkHealth();
      set({ health });
    } catch {
      set({ health: null });
    }
  },

  setOnline: (online: boolean) => set({ isOnline: online }),
  setQueueOpen: (open: boolean) => set({ queueOpen: open }),
  toggleQueueOpen: () => set((s) => ({ queueOpen: !s.queueOpen })),
}));
