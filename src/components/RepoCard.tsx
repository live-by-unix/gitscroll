import { useEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ThumbsUp, ThumbsDown, MessageSquare, Bookmark, Share2, ExternalLink,
  Star, GitFork, CircleDot, Clock, ChevronDown,
} from 'lucide-react';
import type { Repo } from '../types';
import { api, reportInteraction } from '../api';
import { Markdown } from './Markdown';

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

interface Props {
  repo: Repo;
  variant?: 'feed' | 'compact' | 'detail';
  track?: boolean;
  onReactionChange?: (repoKey: string, reaction: 'like' | 'dislike' | null) => void;
  onSaveChange?: (repoKey: string, saved: boolean) => void;
}

export function RepoCard({ repo, variant = 'feed', track = false, onReactionChange, onSaveChange }: Props) {
  const [reaction, setReaction] = useState<'like' | 'dislike' | null>(repo.my_reaction ?? null);
  const [saved, setSaved] = useState(!!repo.saved);
  const [counts, setCounts] = useState<{ likes: number; dislikes: number; saves: number; comments: number } | null>(null);
  const [readmeOpen, setReadmeOpen] = useState(variant === 'detail');
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const dwellRef = useRef<{ visibleSince: number | null; readmeSince: number | null; reported: Set<string> }>({
    visibleSince: null, readmeSince: null, reported: new Set(),
  });

  useEffect(() => {
    setReaction(repo.my_reaction ?? null);
    setSaved(!!repo.saved);
  }, [repo.repo_key, repo.my_reaction, repo.saved]);

  // Fetch social counts lazily for feed cards
  useEffect(() => {
    if (variant === 'compact') return;
    api<{ counts: { likes: number; dislikes: number; saves: number; comments: number }; my_reaction: 'like' | 'dislike' | null; saved: boolean }>(
      `/repos/${repo.owner}/${repo.name}/counts`,
    ).then((d) => {
      setCounts(d.counts);
      if (d.my_reaction !== undefined) setReaction(d.my_reaction);
      if (d.saved !== undefined) setSaved(d.saved);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo.repo_key]);

  const react = useCallback(async (type: 'like' | 'dislike') => {
    if (busy) return;
    const prev = reaction;
    const next = prev === type ? null : type;
    setReaction(next); // optimistic
    setBusy(true);
    try {
      const res = await api<{ reaction: 'like' | 'dislike' | null; counts: { likes: number; dislikes: number; saves: number; comments: number } }>(
        `/repos/${repo.owner}/${repo.name}/reaction`,
        { method: 'PUT', body: { type: next } },
      );
      setCounts(res.counts);
      onReactionChange?.(repo.repo_key, res.reaction);
    } catch {
      setReaction(prev); // rollback
    } finally {
      setBusy(false);
    }
  }, [busy, reaction, repo.owner, repo.name, repo.repo_key, onReactionChange]);

  const toggleSave = useCallback(async () => {
    if (busy) return;
    const prev = saved;
    const next = !saved;
    setSaved(next);
    setBusy(true);
    try {
      await api(`/repos/${repo.owner}/${repo.name}/save`, { method: 'PUT', body: { saved: next } });
      onSaveChange?.(repo.repo_key, next);
    } catch {
      setSaved(prev);
    } finally {
      setBusy(false);
    }
  }, [busy, saved, repo.owner, repo.name, repo.repo_key, onSaveChange]);

  const share = useCallback(async () => {
    const url = `${window.location.origin}/repo/${repo.owner}/${repo.name}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: repo.full_name, url });
        return;
      } catch { /* fall through to clipboard */ }
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch { /* clipboard unavailable */ }
  }, [repo.owner, repo.name, repo.full_name]);

  // ---- dwell / skip tracking ----
  useEffect(() => {
    if (!track) return;
    const el = cardRef.current;
    if (!el) return;
    const state = dwellRef.current;
    const send = (type: 'view' | 'readme' | 'skip', dwell?: number) => {
      if (state.reported.has(type)) return;
      state.reported.add(type);
      reportInteraction(repo.repo_key, type, dwell);
    };

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            if (state.visibleSince === null) state.visibleSince = Date.now();
          } else if (state.visibleSince !== null) {
            const dwell = Date.now() - state.visibleSince;
            if (dwell >= 4000) send('view', dwell);
            else if (dwell < 1500) send('skip');
            state.visibleSince = null;
          }
          // README engagement
          const readmeEl = el.querySelector('.readme-body');
          if (readmeEl && entry.isIntersecting) {
            if (state.readmeSince === null) state.readmeSince = Date.now();
          } else if (state.readmeSince !== null) {
            const rd = Date.now() - state.readmeSince;
            if (rd >= 5000) send('readme', rd);
            state.readmeSince = null;
          }
        }
      },
      { threshold: [0, 0.6] },
    );
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, repo.repo_key]);

  const isCompact = variant === 'compact';
  const readme = repo.readme;

  return (
    <article ref={cardRef} className={`repo-card repo-card--${variant}`} aria-label={`Repository ${repo.full_name}`}>
      <header className="repo-card__header">
        <Link to={`/repo/${repo.owner}/${repo.name}`} className="repo-card__avatar-link" tabIndex={-1} aria-hidden="true">
          {repo.owner_avatar_url ? (
            <img className="repo-card__avatar" src={repo.owner_avatar_url} alt="" loading="lazy" />
          ) : (
            <span className="repo-card__avatar repo-card__avatar--fallback">{repo.owner[0]?.toUpperCase()}</span>
          )}
        </Link>
        <div className="repo-card__titleblock">
          <div className="repo-card__title-row">
            <Link to={`/repo/${repo.owner}/${repo.name}`} className="repo-card__name">
              {repo.full_name}
            </Link>
            {repo.owner_type === 'Organization' && <span className="badge badge--org">Org</span>}
          </div>
          <div className="repo-card__meta">
            <span className="repo-card__owner">by @{repo.owner}</span>
            {repo.pushed_at && <span className="repo-card__updated"><Clock size={12} /> updated {timeAgo(repo.pushed_at)}</span>}
            {repo.created_at && variant !== 'compact' && <span className="repo-card__created">created {timeAgo(repo.created_at)}</span>}
          </div>
        </div>
        <a className="icon-btn repo-card__github-link" href={repo.html_url} target="_blank" rel="noopener noreferrer"
           aria-label="Open on GitHub" title="Open on GitHub"
           onClick={() => reportInteraction(repo.repo_key, 'open_github')}>
          <ExternalLink size={18} />
        </a>
      </header>

      {repo.description && <p className="repo-card__desc">{repo.description}</p>}

      {!isCompact && repo.reasons && repo.reasons.length > 0 && (
        <div className="repo-card__reasons">
          {repo.reasons.slice(0, 2).map((r) => <span key={r} className="reason-chip">✦ {r}</span>)}
        </div>
      )}

      {repo.topics && repo.topics.length > 0 && (
        <div className="repo-card__topics">
          {repo.topics.slice(0, isCompact ? 3 : 6).map((t) => (
            <Link key={t} to={`/explore?topic=${encodeURIComponent(t)}`} className="topic-chip" onClick={(e) => e.stopPropagation()}>
              {t}
            </Link>
          ))}
        </div>
      )}

      <div className="repo-card__stats">
        <span className="stat" title="Stars"><Star size={14} className="stat__icon stat__icon--star" /> {formatCount(repo.stars)}</span>
        <span className="stat" title="Forks"><GitFork size={14} /> {formatCount(repo.forks)}</span>
        <span className="stat" title="Open issues"><CircleDot size={14} /> {formatCount(repo.open_issues)}</span>
        {repo.language && (
          <span className="stat stat--lang">
            <span className="lang-dot" style={{ background: repo.language_color ?? '#8b949e' }} />
            {repo.language}
          </span>
        )}
      </div>

      {readme && !isCompact && (
        <div className={`readme-wrap ${readmeOpen ? 'readme-wrap--open' : ''}`}>
          <div className="readme-body">
            <Markdown>{readme.length > 20000 ? readme.slice(0, 20000) + '\n\n…' : readme}</Markdown>
          </div>
          <button
            className="readme-toggle"
            onClick={() => setReadmeOpen((v) => !v)}
            aria-expanded={readmeOpen}
          >
            {readmeOpen ? 'Show less' : 'Read README'}
            <ChevronDown size={14} className={readmeOpen ? 'rotated' : ''} />
          </button>
        </div>
      )}
      {!readme && !isCompact && variant === 'detail' && (
        <p className="repo-card__noreadme">No README available for this repository.</p>
      )}

      <div className="repo-card__actions" role="toolbar" aria-label="Repository actions">
        <button
          className={`action-btn ${reaction === 'like' ? 'action-btn--active action-btn--like' : ''}`}
          onClick={() => react('like')}
          aria-pressed={reaction === 'like'}
          aria-label="Like repository"
          title="Like"
        >
          <ThumbsUp size={20} />
          <span className="action-btn__count">{counts ? formatCount(counts.likes) : ''}</span>
        </button>
        <button
          className={`action-btn ${reaction === 'dislike' ? 'action-btn--active action-btn--dislike' : ''}`}
          onClick={() => react('dislike')}
          aria-pressed={reaction === 'dislike'}
          aria-label="Dislike repository"
          title="Dislike"
        >
          <ThumbsDown size={20} />
          <span className="action-btn__count">{counts ? formatCount(counts.dislikes) : ''}</span>
        </button>
        <Link
          to={`/repo/${repo.owner}/${repo.name}#comments`}
          className="action-btn"
          aria-label="View comments"
          title="Comments"
        >
          <MessageSquare size={20} />
          <span className="action-btn__count">{counts ? formatCount(counts.comments) : ''}</span>
        </Link>
        <button
          className={`action-btn ${saved ? 'action-btn--active action-btn--save' : ''}`}
          onClick={toggleSave}
          aria-pressed={saved}
          aria-label={saved ? 'Remove from saved' : 'Save repository'}
          title={saved ? 'Saved' : 'Save'}
        >
          <Bookmark size={20} fill={saved ? 'currentColor' : 'none'} />
        </button>
        <button className="action-btn" onClick={share} aria-label="Share repository" title="Share">
          <Share2 size={20} />
        </button>
      </div>
    </article>
  );
}
