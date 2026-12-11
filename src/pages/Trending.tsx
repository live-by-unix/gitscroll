import { RepoCard } from '../components/RepoCard';
import { useFeed } from '../hooks';
import { Flame, Loader2, RefreshCw } from 'lucide-react';

export function TrendingPage() {
  const feed = useFeed((cursor) => `/feed/trending${cursor ? `?cursor=${cursor}` : ''}`);

  return (
    <div className="page page--feed">
      <div className="feed-header">
        <h1 className="page__title"><Flame size={26} className="title-icon" /> Trending</h1>
        <p className="page__subtitle">The most-starred repositories pushed in the last 45 days.</p>
        <button className="btn btn--ghost btn--sm" onClick={feed.reload}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {feed.loading && feed.items.length === 0 ? (
        <div className="state"><Loader2 size={28} className="spin" /><p>Loading trending…</p></div>
      ) : feed.error ? (
        <div className="state state--error"><p>{feed.error}</p><button className="btn btn--primary" onClick={feed.reload}>Try again</button></div>
      ) : feed.items.length === 0 ? (
        <div className="state"><p>Nothing trending right now.</p></div>
      ) : (
        <div className="feed-list">
          {feed.items.map((repo) => (
            <RepoCard key={repo.repo_key} repo={repo} variant="feed" track={false} />
          ))}
          <div ref={feed.sentinelRef} className="feed-sentinel" />
          {feed.loadingMore && <div className="state state--inline"><Loader2 size={22} className="spin" /><p>Loading more…</p></div>}
        </div>
      )}
    </div>
  );
}
