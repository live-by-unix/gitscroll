import { useEffect, useRef, useState } from 'react';
import { RepoCard } from '../components/RepoCard';
import { useFeed } from '../hooks';
import { Loader2, RefreshCw } from 'lucide-react';

export function ForYouPage() {
  const feed = useFeed((cursor) => `/feed/for-you${cursor ? `?cursor=${cursor}` : ''}`);
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  // Keyboard navigation: j/k or arrows move between cards, l likes, s saves
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;
      const cards = listRef.current?.querySelectorAll<HTMLElement>('.repo-card') ?? [];
      if (!cards.length) return;
      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = Math.min(activeIndex + 1, cards.length - 1);
        setActiveIndex(next);
        cards[next]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = Math.max(activeIndex - 1, 0);
        setActiveIndex(prev);
        cards[prev]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex]);

  return (
    <div className="page page--feed">
      <div className="feed-header">
        <h1 className="page__title">For You</h1>
        <p className="page__subtitle">Personalized repository picks, ranked by what you love.</p>
        <button className="btn btn--ghost btn--sm" onClick={feed.reload}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {feed.error && (
        <div className="state state--error">
          <p>{feed.error}</p>
          <button className="btn btn--primary" onClick={feed.reload}>Try again</button>
        </div>
      )}

      {feed.loading && feed.items.length === 0 ? (
        <div className="state"><Loader2 size={28} className="spin" /><p>Loading your feed…</p></div>
      ) : feed.items.length === 0 && !feed.error ? (
        <div className="state">
          <p>Nothing here yet — the feed will fill up as repositories are indexed.</p>
          <button className="btn btn--primary" onClick={feed.reload}>Refresh</button>
        </div>
      ) : (
        <div className="feed-list" ref={listRef}>
          {feed.items.map((repo, i) => (
            <RepoCard key={repo.repo_key} repo={repo} track variant="feed" />
          ))}
          <div ref={feed.sentinelRef} className="feed-sentinel" />
          {feed.loadingMore && (
            <div className="state state--inline"><Loader2 size={22} className="spin" /><p>Loading more…</p></div>
          )}
          {!feed.hasMore && feed.items.length > 0 && (
            <p className="feed-end">You've reached the end of this feed.</p>
          )}
        </div>
      )}
      <p className="kbd-hint">j/k or ↑/↓ to navigate</p>
    </div>
  );
}
