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
  health: HealthResponse | null;
  initAuth: () => Promise<void>;
  unlock: (passphrase: string) => Promise<boolean>;
  lock: () => void;
  refreshHealth: () => Promise<void>;
}

export const useUiStore = create<UiState>((set) => ({
  authStatus: getStoredPassphrase() ? 'checking' : 'locked',
  authError: null,
  oauthEnabled: false,
  health: null,

  initAuth: async () => {
    const token = getStoredPassphrase();
    if (!token) {
      set({ authStatus: 'locked', authError: null });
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
        set({
          authStatus: 'locked',
          authError: err instanceof Error ? err.message : 'Unable to reach Worker.',
        });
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
}));
