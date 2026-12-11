import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RepoCard } from '../components/RepoCard';
import { useFeed } from '../hooks';
import { api } from '../api';
import { Search, Loader2, X } from 'lucide-react';

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get('q') ?? '');
  const q = params.get('q') ?? '';
  const language = params.get('language') ?? '';
  const topic = params.get('topic') ?? '';
  const sort = params.get('sort') ?? 'stars';
  const [languages, setLanguages] = useState<{ language: string; count: number }[]>([]);

  useEffect(() => {
    api<{ languages: { language: string; count: number }[] }>('/meta/languages')
      .then((d) => setLanguages(d.languages))
      .catch(() => {});
  }, []);

  // Debounce the search input into the URL
  useEffect(() => {
    const t = setTimeout(() => {
      const next = new URLSearchParams(params);
      if (input.trim()) next.set('q', input.trim()); else next.delete('q');
      if (next.toString() !== params.toString()) setParams(next, { replace: true });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input]);

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (language) p.set('language', language);
    if (topic) p.set('topic', topic);
    p.set('sort', sort);
    p.set('order', 'desc');
    return p.toString();
  }, [q, language, topic, sort]);

  const feed = useFeed(
    (cursor) => `/repos/search?${qs}${cursor ? `&cursor=${cursor}` : ''}`,
    qs || 'empty',
  );

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <div className="page">
      <div className="page__header">
        <h1 className="page__title">Search</h1>
        <p className="page__subtitle">Find repositories by name, description, topic, or owner.</p>
      </div>

      <div className="search-bar">
        <Search size={18} className="search-bar__icon" />
        <input
          type="search"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Search repositories…"
          aria-label="Search repositories"
          autoFocus
        />
        {input && (
          <button className="icon-btn" onClick={() => setInput('')} aria-label="Clear search">
            <X size={16} />
          </button>
        )}
      </div>

      <div className="filters">
        <label className="filter">
          <span>Language</span>
          <select value={language} onChange={(e) => set('language', e.target.value)}>
            <option value="">Any</option>
            {languages.map((l) => <option key={l.language} value={l.language}>{l.language}</option>)}
          </select>
        </label>
        <label className="filter">
          <span>Topic</span>
          <input
            type="text"
            value={topic}
            onChange={(e) => set('topic', e.target.value)}
            placeholder="e.g. cli"
          />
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

      {!qs && (
        <div className="state"><p>Type to search across millions of repositories.</p></div>
      )}

      {qs && feed.loading && feed.items.length === 0 ? (
        <div className="state"><Loader2 size={28} className="spin" /><p>Searching…</p></div>
      ) : qs && feed.error ? (
        <div className="state state--error"><p>{feed.error}</p><button className="btn btn--primary" onClick={feed.reload}>Try again</button></div>
      ) : qs && feed.items.length === 0 ? (
        <div className="state"><p>No results for “{q}”.</p></div>
      ) : qs ? (
        <>
          <p className="search-count">Results for filters</p>
          <div className="card-grid">
            {feed.items.map((repo) => <RepoCard key={repo.repo_key} repo={repo} variant="compact" />)}
          </div>
          <div ref={feed.sentinelRef} />
          {feed.loadingMore && <div className="state state--inline"><Loader2 size={22} className="spin" /></div>}
        </>
      ) : null}
    </div>
  );
}
