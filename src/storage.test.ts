import { describe, it, expect, beforeEach } from 'vitest';
import { loadSettings, saveSettings, DEFAULT_SETTINGS } from './storage';

// Minimal localStorage stub for node environment
const store = new Map<string, string>();
const localStorageMock = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
};
(globalThis as { localStorage?: unknown }).localStorage = localStorageMock;
(globalThis as { document?: unknown }).document = { documentElement: { dataset: {} } };

beforeEach(() => store.clear());

describe('settings storage', () => {
  it('returns defaults when empty', () => {
    const s = loadSettings();
    expect(s.theme).toBe('dark');
    expect(s.version).toBe(1);
    expect(s.preferredLanguages).toEqual([]);
  });

  it('persists and reloads settings', () => {
    saveSettings({ theme: 'light', preferredLanguages: ['Python', 'Rust'], reducedMotion: true });
    const s = loadSettings();
    expect(s.theme).toBe('light');
    expect(s.preferredLanguages).toEqual(['Python', 'Rust']);
    expect(s.reducedMotion).toBe(true);
  });

  it('recovers from corrupt data', () => {
    store.set('gs:settings:v1', '{not json');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('rejects wrong version', () => {
    store.set('gs:settings:v1', JSON.stringify({ version: 99, theme: 'light' }));
    expect(loadSettings().theme).toBe('dark');
  });

  it('filters non-string entries in arrays', () => {
    store.set('gs:settings:v1', JSON.stringify({ version: 1, preferredLanguages: ['Go', 42, null] }));
    expect(loadSettings().preferredLanguages).toEqual(['Go']);
  });
});
