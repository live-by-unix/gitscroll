/**
 * Versioned LocalStorage settings with safe parsing and defaults.
 * Stores non-sensitive UI preferences only — social data lives in Neon.
 */

export interface LocalSettings {
  version: 1;
  theme: 'dark' | 'light';
  reducedMotion: boolean;
  preferredLanguages: string[];
  preferredTopics: string[];
  feedDensity: 'comfortable' | 'compact';
  showReadme: boolean;
}

const KEY = 'gs:settings:v1';

export const DEFAULT_SETTINGS: LocalSettings = {
  version: 1,
  theme: 'dark',
  reducedMotion: false,
  preferredLanguages: [],
  preferredTopics: [],
  feedDensity: 'comfortable',
  showReadme: true,
};

export function loadSettings(): LocalSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<LocalSettings>;
    if (parsed.version !== 1) return { ...DEFAULT_SETTINGS };
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      preferredLanguages: Array.isArray(parsed.preferredLanguages) ? parsed.preferredLanguages.filter((x) => typeof x === 'string') : [],
      preferredTopics: Array.isArray(parsed.preferredTopics) ? parsed.preferredTopics.filter((x) => typeof x === 'string') : [],
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch: Partial<LocalSettings>): LocalSettings {
  const next = { ...loadSettings(), ...patch, version: 1 as const };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage may be unavailable (private mode); ignore
  }
  applyLocalSettings(next);
  return next;
}

export function applyLocalSettings(settings?: LocalSettings) {
  const s = settings ?? loadSettings();
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.dataset.reducedMotion = s.reducedMotion ? 'true' : 'false';
}
