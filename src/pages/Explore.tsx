import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RepoCard } from '../components/RepoCard';
import { useFeed } from '../hooks';
import { api } from '../api';
import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';

const TOPICS = ['cli', 'api', 'web-framework', 'machine-learning', 'game-development', 'database', 'devops', 'compiler', 'discord-bot', ' blockchain', 'react', 'python', 'rust', 'self-hosted', 'automation', 'ide', 'terminal', '3d', 'music', 'security'];

export function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const language = params.get('language') ?? '';
  const topic = params.get('topic') ?? '';
  const sort = params.get('sort') ?? 'stars';
  const [languages, setLanguages] = useState<{ language: string; count: number }[]>([]);

  useEffect(() => {
    api<{ languages: { language: string; count: number }[] }>('/meta/languages')
      .then((d) => setLanguages(d.languages))
      .catch(() => {});
  }, []);

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (language) p.set('language', language);
    if (topic) p.set('topic', topic);
    p.set('sort', sort);
    p.set('order', 'desc');
    return p.toString();
  }, [language, topic, sort]);

  const feed = useFeed(
    (cursor) => `/feed/explore?${qs}${cursor ? `&cursor=${cursor}` : ''}`,
    qs,
  );

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <div className="page">
      <div className="page__header">
        <h1 className="page__title">Explore</h1>
        <p className="page__subtitle">Browse repositories by language, topic, and popularity.</p>
      </div>

      <div className="filters">
        <label className="filter">
          <span>Language</span>
          <select value={language} onChange={(e) => set('language', e.target.value)}>
            <option value="">All languages</option>
            {languages.map((l) => (
              <option key={l.language} value={l.language}>{l.language} ({l.count})</option>
            ))}
          </select>
        </label>
        <label className="filter">
          <span>Topic</span>
          <select value={topic} onChange={(e) => set('topic', e.target.value)}>
            <option value="">All topics</option>
            {TOPICS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="filter">
          <span>Sort</span>
          <select value={sort} onChange={(e) => set('sort', e.target.value)}>
            <option value="stars">Most stars</option>
            <option value="updated">Recently updated</option>
            <option value="created">Recently created</option>
          </select>
        </label>
      </div>

      {feed.loading && feed.items.length === 0 ? (
        <div className="state"><Loader2 size={28} className="spin" /><p>Loading…</p></div>
      ) : feed.error ? (
        <div className="state state--error"><p>{feed.error}</p><button className="btn btn--primary" onClick={feed.reload}>Try again</button></div>
      ) : feed.items.length === 0 ? (
        <div className="state"><p>No repositories match those filters.</p></div>
      ) : (
        <div className="card-grid">
          {feed.items.map((repo) => (
            <RepoCard key={repo.repo_key} repo={repo} variant="compact" />
          ))}
        </div>
      )}

      <div ref={feed.sentinelRef} />
      {feed.loadingMore && <div className="state state--inline"><Loader2 size={22} className="spin" /></div>}
    </div>
  );
}
