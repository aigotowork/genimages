import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, PREFS_STORAGE_KEY, loadStoredPrefs, resolveTheme, usePrefsStore } from './prefsStore';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length() {
    return this.store.size;
  }
  clear() {
    this.store.clear();
  }
  getItem(key: string) {
    return this.store.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
  setItem(key: string, value: string) {
    this.store.set(key, value);
  }
}

describe('prefsStore', () => {
  beforeEach(() => {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
    usePrefsStore.getState().resetAll();
  });

  it('persists updated preferences and resolves theme cleanly', () => {
    usePrefsStore.getState().setPref('theme', 'dark');
    usePrefsStore.getState().setPref('pageSize', 120);
    usePrefsStore.getState().setPref('gifPixelated', true);
    usePrefsStore.getState().setPref('gridDensity', 'compact');

    const loaded = loadStoredPrefs();
    expect(loaded.theme).toBe('dark');
    expect(loaded.pageSize).toBe(120);
    expect(loaded.gifPixelated).toBe(true);
    expect(loaded.gridDensity).toBe('compact');
    expect(resolveTheme('dark')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
  });

  it('falls back to defaults on corrupted storage values', () => {
    window.localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({ theme: 'neon', pageSize: 999, transparentBg: 'invalid', gridDensity: 'huge' }),
    );
    const loaded = loadStoredPrefs();
    expect(loaded.theme).toBe(DEFAULT_PREFS.theme);
    expect(loaded.pageSize).toBe(DEFAULT_PREFS.pageSize);
    expect(loaded.transparentBg).toBe(DEFAULT_PREFS.transparentBg);
    expect(loaded.gridDensity).toBe(DEFAULT_PREFS.gridDensity);
  });

  it('resets a subset of keys without touching others', () => {
    usePrefsStore.getState().setPref('theme', 'dark');
    usePrefsStore.getState().setPref('gifPixelated', true);
    usePrefsStore.getState().resetSection(['theme']);

    const state = usePrefsStore.getState();
    expect(state.theme).toBe(DEFAULT_PREFS.theme);
    expect(state.gifPixelated).toBe(true);
  });
});
