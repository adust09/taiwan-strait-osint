export type AppMode = 'civilian' | 'analyst';

export const APP_MODE_STORAGE_KEY = 'sb_app_mode';

export function loadAppMode(): AppMode {
  if (typeof window === 'undefined') return 'civilian';
  try {
    return localStorage.getItem(APP_MODE_STORAGE_KEY) === 'analyst' ? 'analyst' : 'civilian';
  } catch {
    return 'civilian';
  }
}

export function saveAppMode(mode: AppMode): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(APP_MODE_STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
}
