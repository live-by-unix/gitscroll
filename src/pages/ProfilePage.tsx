import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api';
import { useSession } from '../auth';
import type { MeResponse, Profile, Repo } from '../types';
import { RepoCard } from '../components/RepoCard';
import { Loader2, User as UserIcon, ThumbsUp, MessageSquare, Bookmark, CalendarDays } from 'lucide-react';

interface PublicProfile extends Profile {
  created_at?: string;
}

interface Response {
  profile: PublicProfile;
  stats: { likes: number; comments: number; saves: number };
  saved_repos: Repo[];
}

export function ProfilePage() {
  const { username = '' } = useParams();
  const { data: session } = useSession();
  const [data, setData] = useState<Response | null>(null);
  const [meUsername, setMeUsername] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (session?.user) {
      api<MeResponse>('/me').then((m) => setMeUsername(m.profile.username)).catch(() => {});
    }
  }, [session?.user]);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api<Response>(`/users/${encodeURIComponent(username)}`)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load profile'))
      .finally(() => setLoading(false));
  }, [username]);

  if (loading) return <div className="state"><Loader2 size={28} className="spin" /><p>Loading profile…</p></div>;
  if (error || !data) {
    return (
      <div className="state state--error">
        <UserIcon size={40} />
        <h1 className="page__title">User not found</h1>
        <p>{error ?? 'This profile does not exist.'}</p>
      </div>
    );
  }

  const { profile, stats, saved_repos } = data;
  const isMe = !!meUsername && meUsername.toLowerCase() === profile.username.toLowerCase();

  return (
    <div className="page page--profile">
      <div className="profile-card">
        {profile.avatar_url ? (
          <img src={profile.avatar_url} alt="" className="profile-card__avatar" />
        ) : (
          <span className="profile-card__avatar profile-card__avatar--fallback">
            {(profile.display_name || profile.username)[0]?.toUpperCase()}
          </span>
        )}
        <div className="profile-card__info">
          <h1 className="profile-card__name">{profile.display_name || profile.username}</h1>
          <p className="profile-card__handle">@{profile.username}</p>
          {profile.bio && <p className="profile-card__bio">{profile.bio}</p>}
          {profile.created_at && (
            <p className="profile-card__joined">
              <CalendarDays size={14} /> Joined {new Date(profile.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </p>
          )}
        </div>
        <div className="profile-card__stats">
          <span title="Likes given"><ThumbsUp size={14} /> {stats.likes}</span>
          <span title="Comments"><MessageSquare size={14} /> {stats.comments}</span>
          <span title="Saved"><Bookmark size={14} /> {stats.saves}</span>
        </div>
      </div>

      {saved_repos.length > 0 && (
        <section>
          <h2 className="section-title">Public saved repositories</h2>
          <div className="card-grid">
            {saved_repos.map((r) => <RepoCard key={r.repo_key} repo={r} variant="compact" />)}
          </div>
        </section>
      )}

      {!isMe && (
        <p className="profile-hint">
          <Link to="/settings">Edit your own profile</Link> in settings.
        </p>
      )}
    </div>
  );
}
