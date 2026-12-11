import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSession, signOut, clearTokenCache } from '../auth';
import { api } from '../api';
import { loadSettings, saveSettings, type LocalSettings } from '../storage';
import type { MeResponse } from '../types';
import { Loader2, LogOut, Check } from 'lucide-react';

const LANGUAGES = ['TypeScript', 'JavaScript', 'Python', 'Rust', 'Go', 'Java', 'C', 'C++', 'C#', 'Ruby', 'PHP', 'Swift', 'Kotlin', 'HTML', 'CSS', 'Shell', 'Vue', 'Dart', 'Lua', 'Zig', 'Elixir', 'Haskell', 'Scala', 'R', 'Jupyter Notebook', 'Dockerfile', 'Astro', 'Svelte'];
const TOPICS = ['cli', 'api', 'web-framework', 'machine-learning', 'game-development', 'database', 'devops', 'compiler', 'automation', 'ide', 'terminal', 'security', 'self-hosted', 'react', 'python', 'rust', 'blockchain', '3d', 'music', 'discord-bot'];

export function SettingsPage() {
  const { data: session, isPending } = useSession();
  const navigate = useNavigate();
  const [settings, setSettings] = useState<LocalSettings>(loadSettings());
  const [me, setMe] = useState<MeResponse | null>(null);
  const [profileForm, setProfileForm] = useState({ username: '', display_name: '', bio: '', show_saved: false });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    if (session?.user) {
      api<MeResponse>('/me').then((m) => {
        setMe(m);
        setProfileForm({
          username: m.profile.username,
          display_name: m.profile.display_name ?? '',
          bio: m.profile.bio ?? '',
          show_saved: !!m.profile.show_saved,
        });
      }).catch(() => {});
    }
  }, [session?.user]);

  if (isPending) return <div className="state"><Loader2 size={28} className="spin" /></div>;

  if (!session?.user) {
    return (
      <div className="page">
        <h1 className="page__title">Settings</h1>
        <div className="state">
          <p>Sign in to manage your account settings.</p>
          <Link to="/signin" className="btn btn--primary">Sign in</Link>
        </div>
      </div>
    );
  }

  const update = (patch: Partial<LocalSettings>) => setSettings(saveSettings(patch));

  const toggleIn = (list: string[], value: string) =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];

  const saveProfile = async () => {
    setSaving(true);
    setSavedMsg('');
    try {
      const res = await api<{ profile: MeResponse['profile'] }>('/me/profile', {
        method: 'PATCH',
        body: {
          username: profileForm.username,
          display_name: profileForm.display_name,
          bio: profileForm.bio,
          show_saved: profileForm.show_saved,
          settings: {
            preferredLanguages: settings.preferredLanguages,
            preferredTopics: settings.preferredTopics,
            feedDensity: settings.feedDensity,
            showReadme: settings.showReadme,
          },
        },
      });
      setMe((m) => (m ? { ...m, profile: res.profile } : m));
      setSavedMsg('Saved.');
      setTimeout(() => setSavedMsg(''), 2500);
    } catch (e) {
      setSavedMsg(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const logout = async () => {
    await signOut();
    clearTokenCache();
    navigate('/');
  };

  return (
    <div className="page page--settings">
      <h1 className="page__title">Settings</h1>

      <section className="settings-section">
        <h2 className="section-title">Appearance</h2>
        <div className="setting-row">
          <div>
            <label className="setting-label" htmlFor="theme">Theme</label>
            <p className="setting-desc">Switch between dark and light mode.</p>
          </div>
          <select
            id="theme"
            value={settings.theme}
            onChange={(e) => update({ theme: e.target.value as 'dark' | 'light' })}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </div>
        <div className="setting-row">
          <div>
            <label className="setting-label" htmlFor="motion">Reduced motion</label>
            <p className="setting-desc">Minimize animations and smooth scrolling.</p>
          </div>
          <input
            id="motion"
            type="checkbox"
            checked={settings.reducedMotion}
            onChange={(e) => update({ reducedMotion: e.target.checked })}
          />
        </div>
        <div className="setting-row">
          <div>
            <label className="setting-label" htmlFor="density">Feed density</label>
            <p className="setting-desc">Compact cards show more repositories per screen.</p>
          </div>
          <select
            id="density"
            value={settings.feedDensity}
            onChange={(e) => update({ feedDensity: e.target.value as 'comfortable' | 'compact' })}
          >
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </select>
        </div>
      </section>

      <section className="settings-section">
        <h2 className="section-title">Recommendations</h2>
        <p className="setting-desc" style={{ marginBottom: 12 }}>
          Preferred languages and topics bias your For You feed toward what you like.
        </p>
        <div className="chip-picker">
          {LANGUAGES.map((l) => (
            <button
              key={l}
              type="button"
              className={`chip ${settings.preferredLanguages.includes(l) ? 'chip--active' : ''}`}
              onClick={() => update({ preferredLanguages: toggleIn(settings.preferredLanguages, l) })}
              aria-pressed={settings.preferredLanguages.includes(l)}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="chip-picker" style={{ marginTop: 12 }}>
          {TOPICS.map((t) => (
            <button
              key={t}
              type="button"
              className={`chip ${settings.preferredTopics.includes(t) ? 'chip--active' : ''}`}
              onClick={() => update({ preferredTopics: toggleIn(settings.preferredTopics, t) })}
              aria-pressed={settings.preferredTopics.includes(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-section">
        <h2 className="section-title">Profile</h2>
        <div className="settings-form">
          <label>
            <span>Username</span>
            <input
              value={profileForm.username}
              onChange={(e) => setProfileForm({ ...profileForm, username: e.target.value })}
              pattern="[a-zA-Z0-9_-]{2,32}"
            />
          </label>
          <label>
            <span>Display name</span>
            <input
              value={profileForm.display_name}
              onChange={(e) => setProfileForm({ ...profileForm, display_name: e.target.value })}
              maxLength={80}
            />
          </label>
          <label>
            <span>Bio</span>
            <textarea
              value={profileForm.bio}
              onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
              maxLength={500}
              rows={3}
            />
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={profileForm.show_saved}
              onChange={(e) => setProfileForm({ ...profileForm, show_saved: e.target.checked })}
            />
            <span>Make my saved repositories public on my profile</span>
          </label>
          <div className="settings-form__actions">
            <button className="btn btn--primary" onClick={saveProfile} disabled={saving}>
              {saving ? 'Saving…' : 'Save profile'}
            </button>
            {savedMsg && <span className="settings-form__msg"><Check size={14} /> {savedMsg}</span>}
          </div>
        </div>
      </section>

      <section className="settings-section">
        <h2 className="section-title">Account</h2>
        <p className="setting-desc">
          Signed in as <strong>{me?.user.email ?? session.user.email}</strong>
        </p>
        <button className="btn btn--danger" onClick={logout}>
          <LogOut size={16} /> Sign out
        </button>
      </section>
    </div>
  );
}
