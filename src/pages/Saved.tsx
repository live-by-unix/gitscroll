import { RepoCard } from '../components/RepoCard';
import { useFeed } from '../hooks';
import { useSession } from '../auth';
import { Link } from 'react-router-dom';
import { Bookmark, Loader2 } from 'lucide-react';

export function SavedPage() {
  const { data: session, isPending } = useSession();
  const feed = useFeed((cursor) => `/me/saved${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);

  if (isPending) {
    return <div className="state"><Loader2 size={28} className="spin" /></div>;
  }
  if (!session?.user) {
    return (
      <div className="state">
        <Bookmark size={40} />
        <h1 className="page__title">Saved</h1>
        <p>Sign in to save repositories and build your collection.</p>
        <Link to="/signin" className="btn btn--primary">Sign in</Link>
      </div>
    );
  }

  return (
    <div className="page page--feed">
      <div className="feed-header">
        <h1 className="page__title">Saved</h1>
        <p className="page__subtitle">Repositories you've bookmarked for later.</p>
      </div>

      {feed.loading && feed.items.length === 0 ? (
        <div className="state"><Loader2 size={28} className="spin" /><p>Loading saved…</p></div>
      ) : feed.error ? (
        <div className="state state--error"><p>{feed.error}</p><button className="btn btn--primary" onClick={feed.reload}>Try again</button></div>
      ) : feed.items.length === 0 ? (
        <div className="state">
          <Bookmark size={40} />
          <p>Nothing saved yet. Tap the bookmark on any repository to keep it here.</p>
        </div>
      ) : (
        <div className="feed-list">
          {feed.items.map((repo) => <RepoCard key={repo.repo_key} repo={repo} variant="feed" />)}
          <div ref={feed.sentinelRef} className="feed-sentinel" />
          {feed.loadingMore && <div className="state state--inline"><Loader2 size={22} className="spin" /></div>}
        </div>
      )}
    </div>
  );
}
