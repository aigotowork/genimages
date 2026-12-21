import type { GroupByMode, LayoutMode, PreviewBg } from '@/shared/api/types';
import { create } from 'zustand';

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type SpriteCardSize = 'size-s' | 'size-m' | 'size-l';
export type GridDensity = 'compact' | 'standard' | 'large';
export type PageSizeOption = 30 | 60 | 120;

export interface UserPrefs {
  theme: ThemeMode;
  defaultLayout: LayoutMode;
  defaultGroupBy: GroupByMode;
  gridDensity: GridDensity;
  pageSize: PageSizeOption;
  transparentBg: PreviewBg;
  opaqueBg: 'bg-light' | 'bg-dark';
  spriteCardSize: SpriteCardSize;
  showSpriteGrid: boolean;
  gifPixelated: boolean;
  autoMatchMode: boolean;
}

export const DEFAULT_PREFS: UserPrefs = {
  theme: 'system',
  defaultLayout: 'grid',
  defaultGroupBy: 'none',
  gridDensity: 'standard',
  pageSize: 60,
  transparentBg: 'bg-checker',
  opaqueBg: 'bg-light',
  spriteCardSize: 'size-m',
  showSpriteGrid: true,
  gifPixelated: false,
  autoMatchMode: true,
};

export const PREFS_STORAGE_KEY = 'genimages.prefs.v1';

const VALID_THEMES: ThemeMode[] = ['system', 'light', 'dark'];
const VALID_LAYOUTS: LayoutMode[] = ['grid', 'canvas'];
const VALID_GROUP_BYS: GroupByMode[] = ['none', 'group', 'mode', 'status', 'date'];
const VALID_GRID_DENSITIES: GridDensity[] = ['compact', 'standard', 'large'];
const VALID_PAGE_SIZES: PageSizeOption[] = [30, 60, 120];
const VALID_BGS: PreviewBg[] = ['bg-checker', 'bg-dark', 'bg-light', 'bg-green'];
const VALID_OPAQUE_BGS: Array<'bg-light' | 'bg-dark'> = ['bg-light', 'bg-dark'];
const VALID_CARD_SIZES: SpriteCardSize[] = ['size-s', 'size-m', 'size-l'];

export function resolveTheme(theme: ThemeMode): ResolvedTheme {
  if (theme === 'light' || theme === 'dark') return theme;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyThemeToDocument(theme: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(theme);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', resolved === 'dark' ? '#121210' : '#f6f5f2');
    }
  }
  return resolved;
}

export function loadStoredPrefs(): UserPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<UserPrefs>;
    return {
      theme: VALID_THEMES.includes(parsed.theme as ThemeMode)
        ? (parsed.theme as ThemeMode)
        : DEFAULT_PREFS.theme,
      defaultLayout: VALID_LAYOUTS.includes(parsed.defaultLayout as LayoutMode)
        ? (parsed.defaultLayout as LayoutMode)
        : DEFAULT_PREFS.defaultLayout,
      defaultGroupBy: VALID_GROUP_BYS.includes(parsed.defaultGroupBy as GroupByMode)
        ? (parsed.defaultGroupBy as GroupByMode)
        : DEFAULT_PREFS.defaultGroupBy,
      gridDensity: VALID_GRID_DENSITIES.includes(parsed.gridDensity as GridDensity)
        ? (parsed.gridDensity as GridDensity)
        : DEFAULT_PREFS.gridDensity,
      pageSize: VALID_PAGE_SIZES.includes(parsed.pageSize as PageSizeOption)
        ? (parsed.pageSize as PageSizeOption)
        : DEFAULT_PREFS.pageSize,
      transparentBg: VALID_BGS.includes(parsed.transparentBg as PreviewBg)
        ? (parsed.transparentBg as PreviewBg)
        : DEFAULT_PREFS.transparentBg,
      opaqueBg: VALID_OPAQUE_BGS.includes(parsed.opaqueBg as 'bg-light' | 'bg-dark')
        ? (parsed.opaqueBg as 'bg-light' | 'bg-dark')
        : DEFAULT_PREFS.opaqueBg,
      spriteCardSize: VALID_CARD_SIZES.includes(parsed.spriteCardSize as SpriteCardSize)
        ? (parsed.spriteCardSize as SpriteCardSize)
        : DEFAULT_PREFS.spriteCardSize,
      showSpriteGrid:
        typeof parsed.showSpriteGrid === 'boolean' ? parsed.showSpriteGrid : DEFAULT_PREFS.showSpriteGrid,
      gifPixelated:
        typeof parsed.gifPixelated === 'boolean' ? parsed.gifPixelated : DEFAULT_PREFS.gifPixelated,
      autoMatchMode:
        typeof parsed.autoMatchMode === 'boolean' ? parsed.autoMatchMode : DEFAULT_PREFS.autoMatchMode,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function persistPrefs(prefs: UserPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore storage quota / privacy mode errors */
  }
}

interface PrefsState extends UserPrefs {
  resolvedTheme: ResolvedTheme;
  setPref: <K extends keyof UserPrefs>(key: K, value: UserPrefs[K]) => void;
  resetSection: (keys: Array<keyof UserPrefs>) => void;
  resetAll: () => void;
  syncSystemTheme: () => void;
}

const initialPrefs = loadStoredPrefs();
const initialResolved = applyThemeToDocument(initialPrefs.theme);

function pickUserPrefs(state: PrefsState): UserPrefs {
  return {
    theme: state.theme,
    defaultLayout: state.defaultLayout,
    defaultGroupBy: state.defaultGroupBy,
    gridDensity: state.gridDensity,
    pageSize: state.pageSize,
    transparentBg: state.transparentBg,
    opaqueBg: state.opaqueBg,
    spriteCardSize: state.spriteCardSize,
    showSpriteGrid: state.showSpriteGrid,
    gifPixelated: state.gifPixelated,
    autoMatchMode: state.autoMatchMode,
  };
}

export const usePrefsStore = create<PrefsState>((set, get) => ({
  ...initialPrefs,
  resolvedTheme: initialResolved,

  setPref: (key, value) => {
    const next = { ...pickUserPrefs(get()), [key]: value };
    persistPrefs(next);
    const resolvedTheme = key === 'theme' ? applyThemeToDocument(next.theme) : get().resolvedTheme;
    set({ ...next, resolvedTheme });
  },

  resetSection: (keys) => {
    const current = pickUserPrefs(get());
    const next = { ...current };
    for (const k of keys) {
      (next as Record<string, unknown>)[k] = DEFAULT_PREFS[k];
    }
    persistPrefs(next);
    const resolvedTheme = keys.includes('theme') ? applyThemeToDocument(next.theme) : get().resolvedTheme;
    set({ ...next, resolvedTheme });
  },

  resetAll: () => {
    persistPrefs({ ...DEFAULT_PREFS });
    const resolvedTheme = applyThemeToDocument(DEFAULT_PREFS.theme);
    set({ ...DEFAULT_PREFS, resolvedTheme });
  },

  syncSystemTheme: () => {
    if (get().theme !== 'system') return;
    const resolvedTheme = applyThemeToDocument('system');
    set({ resolvedTheme });
  },
}));

let systemListenerBound = false;
export function bindSystemThemeListener(): void {
  if (systemListenerBound || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  systemListenerBound = true;
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => usePrefsStore.getState().syncSystemTheme();
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onChange);
  }
}
