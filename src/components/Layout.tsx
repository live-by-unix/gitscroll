import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Flame, Compass, Search, Bookmark, Home, Settings, LogIn, LogOut, User,
} from 'lucide-react';
import { Wordmark } from './Logo';
import { useSession, signOut, clearTokenCache } from '../auth';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { MeResponse } from '../types';

const NAV = [
  { to: '/', label: 'For You', icon: Home, end: true },
  { to: '/explore', label: 'Explore', icon: Compass },
  { to: '/trending', label: 'Trending', icon: Flame },
  { to: '/search', label: 'Search', icon: Search },
  { to: '/saved', label: 'Saved', icon: Bookmark },
];

export function Layout() {
  const { data: session, isPending } = useSession();
  const [me, setMe] = useState<MeResponse | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (session?.user) {
      api<MeResponse>('/me').then(setMe).catch(() => setMe(null));
    } else {
      setMe(null);
    }
  }, [session?.user]);

  const logout = async () => {
    await signOut();
    clearTokenCache();
    setMe(null);
    navigate('/');
  };

  const user = session?.user;
  const profile = me?.profile;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar__brand">
          <Wordmark />
        </div>
        <nav className="sidebar__nav" aria-label="Primary">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-link ${isActive ? 'nav-link--active' : ''}`}>
              <Icon size={22} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar__footer">
          {isPending ? null : user ? (
            <div className="user-chip">
              <NavLink to={`/u/${profile?.username ?? me?.user.id}`} className="user-chip__profile">
                {profile?.avatar_url ? (
                  <img src={profile.avatar_url} alt="" className="avatar avatar--sm" />
                ) : (
                  <span className="avatar avatar--fallback avatar--sm">
                    {(profile?.display_name || user.name || user.email || '?')[0]?.toUpperCase()}
                  </span>
                )}
                <span className="user-chip__name">{profile?.display_name || user.name || 'You'}</span>
              </NavLink>
              <NavLink to="/settings" className="icon-btn" aria-label="Settings" title="Settings">
                <Settings size={18} />
              </NavLink>
              <button className="icon-btn" onClick={logout} aria-label="Sign out" title="Sign out">
                <LogOut size={18} />
              </button>
            </div>
          ) : (
            <NavLink to="/signin" className="btn btn--primary btn--block">
              <LogIn size={18} /> Sign in
            </NavLink>
          )}
        </div>
      </aside>

      <div className="app__body">
        <header className="topbar">
          <Wordmark size={26} />
          <nav className="topbar__nav" aria-label="Primary">
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => `topbar__link ${isActive ? 'topbar__link--active' : ''}`}>
                <Icon size={20} />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="topbar__user">
            {user ? (
              <NavLink to={`/u/${profile?.username ?? me?.user.id}`} aria-label="Your profile">
                {profile?.avatar_url ? (
                  <img src={profile.avatar_url} alt="" className="avatar avatar--sm" />
                ) : (
                  <span className="avatar avatar--fallback avatar--sm">
                    {(profile?.display_name || user.name || '?')[0]?.toUpperCase()}
                  </span>
                )}
              </NavLink>
            ) : (
              <NavLink to="/signin" className="btn btn--primary btn--sm">
                <User size={16} /> Sign in
              </NavLink>
            )}
          </div>
        </header>

        <main className="app__main">
          <Outlet context={{ me, refreshMe: () => api<MeResponse>('/me').then(setMe).catch(() => {}) }} />
        </main>
      </div>
    </div>
  );
}
