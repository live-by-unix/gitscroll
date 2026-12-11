import { Router, type Request, type Response } from 'express';
import { optionalAuth, requireAuth } from './auth.js';
import {
  getRepo, searchRepos, repoKey, topLanguages, getCachedRepoDTOs,
  type RepoDTO, type SearchParams,
} from './github.js';
import { buildUserVector, rankRepos, type UserVector } from './recommend.js';
import {
  ensureProfile, getProfileByUsername, setReaction, setSaved, addComment,
  listComments, listReplies, updateComment, deleteComment, setCommentReaction,
  recordInteraction, markServed, servedKeys, attachUserState, repoCounts,
  sanitizeUsername, type Profile, type CommentRow,
} from './social.js';
import { query, queryOne } from './db.js';
import type { AuthUser } from './auth.js';

export const api = Router();

// ---------- helpers ----------

function actorId(req: Request): string {
  if (req.user) return req.user.id;
  const anon = req.headers['x-anon-id'];
  return typeof anon === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(anon) ? `anon:${anon}` : 'anon:unknown';
}

function parsePage(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function parseCursor(v: unknown): string | null {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const REPO_KEY_RE = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;

function validRepoKey(k: string): boolean {
  return REPO_KEY_RE.test(k) && !k.includes('..');
}

async function repoOr404(owner: string, name: string, res: Response, readme = false) {
  const repo = await getRepo(owner, name, { readme });
  if (!repo) {
    res.status(404).json({ error: 'Repository not found' });
    return null;
  }
  return repo;
}

function searchParamsFromQuery(q: Request['query']): SearchParams {
  const sort = ['stars', 'updated', 'created'].includes(String(q.sort)) ? (q.sort as SearchParams['sort']) : 'stars';
  return {
    q: typeof q.q === 'string' ? q.q.slice(0, 200) : undefined,
    language: typeof q.language === 'string' ? q.language.slice(0, 50) : undefined,
    topic: typeof q.topic === 'string' ? q.topic.slice(0, 50) : undefined,
    sort,
    order: q.order === 'asc' ? 'asc' : 'desc',
    page: parsePage(q.cursor ?? q.page),
    per_page: Math.min(50, Math.max(1, Number(q.per_page) || 20)),
  };
}

// ---------- public ----------

api.get('/health', async (_req, res) => {
  try {
    const { healthCheck } = await import('./db.js');
    const ok = await healthCheck();
    res.json({ ok, service: 'gitscroll-api' });
  } catch {
    res.status(503).json({ ok: false });
  }
});

api.get('/meta/languages', async (_req, res) => {
  try {
    const langs = await topLanguages(40);
    res.json({ languages: langs });
  } catch {
    res.json({ languages: [] });
  }
});

/**
 * For You feed. Cursor is a page number that rotates through a pool of
 * candidate queries; repos are scored against the user's interest vector.
 */
api.get('/feed/for-you', optionalAuth, async (req, res) => {
  try {
    const page = parsePage(req.query.cursor);
    const perPage = 12;
    const actor = actorId(req);

    let vec: UserVector | null = null;
    let preferredLangs: string[] = [];
    let preferredTopics: string[] = [];
    if (req.user) {
      vec = await buildUserVector(req.user.id);
      preferredLangs = [...vec.langs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l]) => l);
      preferredTopics = [...vec.topics.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t]) => t);
    }

    const defaults = ['TypeScript', 'Python', 'Rust', 'Go', 'Swift', 'Kotlin'];
    const langs = preferredLangs.length ? preferredLangs : defaults;
    const topics = preferredTopics.length ? preferredTopics : ['cli', 'api', 'machine-learning', 'web-framework'];

    // Build a rotating set of candidate queries
    const queries: SearchParams[] = [];
    langs.slice(0, 3).forEach((l) =>
      queries.push({ q: `language:${l} stars:>30`, sort: 'updated', order: 'desc', page, per_page: 12 }));
    topics.slice(0, 3).forEach((t) =>
      queries.push({ q: `topic:${t} stars:>20`, sort: 'updated', order: 'desc', page, per_page: 12 }));
    queries.push({ q: 'stars:>200 pushed:>' + new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10), sort: 'stars', page, per_page: 12 });
    queries.push({ q: 'created:>' + new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10) + ' stars:>50', sort: 'stars', page: Math.min(page, 3), per_page: 12 });

    const results = await Promise.allSettled(queries.slice(0, 5).map((p) => searchRepos(p)));
    const candidates: RepoDTO[] = [];
    const seen = new Set<string>();
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      for (const item of r.value.items) {
        if (!seen.has(item.repo_key)) {
          seen.add(item.repo_key);
          candidates.push(item);
        }
      }
    }

    const served = await servedKeys(actor, 'for_you');
    const fresh = candidates.filter((c) => !served.has(c.repo_key));
    const ranked = rankRepos(fresh, vec, { limit: perPage, seedSalt: `p${page}` });

    const items = ranked.slice(0, perPage);
    await markServed(actor, items.map((s) => s.repo.repo_key), 'for_you');
    const withState = await attachUserState(items.map((s) => s.repo), req.user?.id ?? null);

    res.json({
      items: withState.map((r, i) => ({ ...r, score: items[i].score, reasons: items[i].reasons })),
      next_cursor: String(page + 1),
      has_more: items.length >= perPage - 2,
    });
  } catch (e) {
    console.error('[feed/for-you]', e);
    res.status(502).json({ error: 'Failed to load feed' });
  }
});

api.get('/feed/trending', optionalAuth, async (req, res) => {
  try {
    const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
    const result = await searchRepos({
      q: `stars:>300 pushed:>${since}`,
      sort: 'stars', order: 'desc',
      page: parsePage(req.query.cursor), per_page: 20,
    });
    const withState = await attachUserState(result.items, req.user?.id ?? null);
    res.json({
      items: withState,
      next_cursor: String(result.page + 1),
      has_more: result.items.length === result.per_page,
      total: result.total,
    });
  } catch (e) {
    console.error('[feed/trending]', e);
    res.status(502).json({ error: 'Failed to load trending' });
  }
});

api.get('/feed/explore', optionalAuth, async (req, res) => {
  try {
    const params = searchParamsFromQuery(req.query);
    if (!params.q && !params.language && !params.topic) params.q = 'stars:>10';
    const result = await searchRepos(params);
    const withState = await attachUserState(result.items, req.user?.id ?? null);
    res.json({
      items: withState,
      next_cursor: String(result.page + 1),
      has_more: result.items.length === result.per_page,
      total: result.total,
    });
  } catch (e) {
    console.error('[feed/explore]', e);
    res.status(502).json({ error: 'Failed to load explore' });
  }
});

api.get('/repos/search', optionalAuth, async (req, res) => {
  try {
    const params = searchParamsFromQuery(req.query);
    const result = await searchRepos(params);
    const withState = await attachUserState(result.items, req.user?.id ?? null);
    res.json({
      items: withState,
      next_cursor: String(result.page + 1),
      has_more: result.items.length === result.per_page,
      total: result.total,
    });
  } catch (e) {
    console.error('[repos/search]', e);
    res.status(502).json({ error: 'Search failed' });
  }
});

api.get('/repos/:owner/:name', optionalAuth, async (req, res) => {
  try {
    const { owner, name } = req.params;
    const repo = await repoOr404(owner, name, res, true);
    if (!repo) return;
    const [withState, counts] = await Promise.all([
      attachUserState([repo], req.user?.id ?? null),
      repoCounts(repo.repo_key),
    ]);
    res.json({ repo: withState[0], counts });
  } catch (e) {
    console.error('[repos/:owner/:name]', e);
    res.status(502).json({ error: 'Failed to load repository' });
  }
});

api.get('/repos/:owner/:name/counts', optionalAuth, async (req, res) => {
  try {
    const key = repoKey(req.params.owner, req.params.name);
    const counts = await repoCounts(key);
    const state = await attachUserState([{ repo_key: key } as RepoDTO], req.user?.id ?? null);
    res.json({ counts, my_reaction: state[0].my_reaction, saved: state[0].saved });
  } catch (e) {
    console.error('[counts]', e);
    res.status(500).json({ error: 'Failed to load counts' });
  }
});

api.get('/repos/:owner/:name/comments', optionalAuth, async (req, res) => {
  try {
    const key = repoKey(req.params.owner, req.params.name);
    const cursor = parseCursor(req.query.cursor);
    const roots = await listComments(key, req.user?.id ?? null, cursor);
    const replies = await listReplies(roots.map((r) => r.id), req.user?.id ?? null);
    const byParent = new Map<string, CommentRow[]>();
    for (const r of replies) {
      if (!r.parent_id) continue;
      const arr = byParent.get(r.parent_id) ?? [];
      arr.push(r);
      byParent.set(r.parent_id, arr);
    }
    res.json({
      comments: roots.map((c) => ({ ...c, replies: byParent.get(c.id) ?? [] })),
      next_cursor: roots.length === 20 ? roots[roots.length - 1].created_at : null,
    });
  } catch (e) {
    console.error('[comments]', e);
    res.status(500).json({ error: 'Failed to load comments' });
  }
});

api.get('/users/:username', async (req, res) => {
  try {
    const profile = await getProfileByUsername(String(req.params.username));
    if (!profile) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const stats = await queryOne<{ likes: number; comments: number; saves: number }>(
      `select
        (select count(*) from gitscroll.reactions where user_id = $1 and type='like')::int as likes,
        (select count(*) from gitscroll.comments where user_id = $1 and deleted_at is null)::int as comments,
        (select count(*) from gitscroll.saves where user_id = $1)::int as saves`,
      [profile.user_id],
    );
    let savedRepos: RepoDTO[] = [];
    if (profile.show_saved) {
      const rows = await query<{ repo_key: string }>(
        'select repo_key from gitscroll.saves where user_id = $1 order by created_at desc limit 24',
        [profile.user_id],
      );
      const byKey = await getCachedRepoDTOs(rows.map((r) => r.repo_key));
      savedRepos = rows.map((r) => byKey.get(r.repo_key)).filter((d): d is RepoDTO => d !== undefined);
    }
    res.json({
      profile: {
        username: profile.username,
        display_name: profile.display_name,
        bio: profile.bio,
        avatar_url: profile.avatar_url,
        created_at: profile.created_at,
        show_saved: profile.show_saved,
      },
      stats: stats ?? { likes: 0, comments: 0, saves: 0 },
      saved_repos: savedRepos,
    });
  } catch (e) {
    console.error('[users/:username]', e);
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

// ---------- authenticated ----------

api.get('/me', requireAuth, async (req, res) => {
  try {
    const profile = await ensureProfile(req.user as AuthUser);
    res.json({
      user: { id: req.user!.id, email: req.user!.email, name: req.user!.name },
      profile,
    });
  } catch (e) {
    console.error('[me]', e);
    res.status(500).json({ error: 'Failed to load session' });
  }
});

api.patch('/me/profile', requireAuth, async (req, res) => {
  try {
    const profile = await ensureProfile(req.user as AuthUser);
    const b = req.body ?? {};
    const username = typeof b.username === 'string' ? sanitizeUsername(b.username) : profile.username;
    if (typeof b.username === 'string' && !username) {
      res.status(400).json({ error: 'Invalid username (2-32 chars: a-z 0-9 _ -)' });
      return;
    }
    const displayName = typeof b.display_name === 'string' ? b.display_name.slice(0, 80) : profile.display_name;
    const bio = typeof b.bio === 'string' ? b.bio.slice(0, 500) : profile.bio;
    const avatarUrl = typeof b.avatar_url === 'string' && /^https:\/\//.test(b.avatar_url) ? b.avatar_url.slice(0, 500) : profile.avatar_url;
    const showSaved = typeof b.show_saved === 'boolean' ? b.show_saved : profile.show_saved;
    const settings =
      b.settings && typeof b.settings === 'object' && !Array.isArray(b.settings)
        ? { ...profile.settings, ...b.settings }
        : profile.settings;

    if (username !== profile.username) {
      const clash = await queryOne('select 1 from gitscroll.profiles where lower(username)=lower($1) and user_id<>$2', [username, profile.user_id]);
      if (clash) {
        res.status(409).json({ error: 'Username already taken' });
        return;
      }
    }

    const updated = await queryOne<Profile>(
      `update gitscroll.profiles set username=$2, display_name=$3, bio=$4, avatar_url=$5,
        show_saved=$6, settings=$7, updated_at=now() where user_id=$1 returning *`,
      [profile.user_id, username, displayName, bio, avatarUrl, showSaved, JSON.stringify(settings)],
    );
    res.json({ profile: updated });
  } catch (e) {
    console.error('[me/profile]', e);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

api.put('/repos/:owner/:name/reaction', requireAuth, async (req, res) => {
  try {
    const key = repoKey(req.params.owner, req.params.name);
    const type = req.body?.type;
    if (type !== null && type !== 'like' && type !== 'dislike') {
      res.status(400).json({ error: 'type must be like, dislike, or null' });
      return;
    }
    const result = await setReaction(req.user!.id, key, type);
    const counts = await repoCounts(key);
    res.json({ ...result, counts });
  } catch (e) {
    console.error('[reaction]', e);
    res.status(500).json({ error: 'Failed to update reaction' });
  }
});

api.put('/repos/:owner/:name/save', requireAuth, async (req, res) => {
  try {
    const key = repoKey(req.params.owner, req.params.name);
    const saved = req.body?.saved === true;
    await setSaved(req.user!.id, key, saved);
    res.json({ saved });
  } catch (e) {
    console.error('[save]', e);
    res.status(500).json({ error: 'Failed to update save' });
  }
});

api.get('/me/saved', requireAuth, async (req, res) => {
  try {
    const cursor = parseCursor(req.query.cursor);
    const rows = await query<{ repo_key: string; created_at: string }>(
      `select repo_key, created_at from gitscroll.saves where user_id=$1
       and ($2::timestamptz is null or created_at < $2::timestamptz)
       order by created_at desc limit 20`,
      [req.user!.id, cursor],
    );
    const byKey = await getCachedRepoDTOs(rows.map((r) => r.repo_key));
    const items = rows.map((r) => byKey.get(r.repo_key)).filter((d): d is RepoDTO => d !== undefined);
    res.json({
      items: await attachUserState(items, req.user!.id),
      next_cursor: rows.length === 20 ? rows[rows.length - 1].created_at : null,
    });
  } catch (e) {
    console.error('[me/saved]', e);
    res.status(500).json({ error: 'Failed to load saved repos' });
  }
});

api.post('/repos/:owner/:name/comments', requireAuth, async (req, res) => {
  try {
    const key = repoKey(req.params.owner, req.params.name);
    const body = typeof req.body?.body === 'string' ? req.body.body : '';
    const parentId = typeof req.body?.parent_id === 'string' ? req.body.parent_id : null;
    const result = await addComment(req.user!.id, key, body, parentId);
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    await recordInteraction(req.user!.id, key, 'comment');
    res.status(201).json({ id: result.id });
  } catch (e) {
    console.error('[add comment]', e);
    res.status(500).json({ error: 'Failed to post comment' });
  }
});

api.patch('/comments/:id', requireAuth, async (req, res) => {
  try {
    const body = typeof req.body?.body === 'string' ? req.body.body : '';
    const result = await updateComment(req.user!.id, req.params.id, body);
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  } catch (e) {
    console.error('[edit comment]', e);
    res.status(500).json({ error: 'Failed to update comment' });
  }
});

api.delete('/comments/:id', requireAuth, async (req, res) => {
  try {
    const result = await deleteComment(req.user!.id, req.params.id);
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  } catch (e) {
    console.error('[delete comment]', e);
    res.status(500).json({ error: 'Failed to delete comment' });
  }
});

api.put('/comments/:id/reaction', requireAuth, async (req, res) => {
  try {
    const type = req.body?.type;
    if (type !== null && type !== 'like' && type !== 'dislike') {
      res.status(400).json({ error: 'type must be like, dislike, or null' });
      return;
    }
    const result = await setCommentReaction(req.user!.id, req.params.id, type);
    res.json(result);
  } catch (e) {
    console.error('[comment reaction]', e);
    res.status(500).json({ error: 'Failed to update reaction' });
  }
});

api.post('/interactions', requireAuth, async (req, res) => {
  try {
    const { repo_key, type, dwell_ms } = req.body ?? {};
    if (typeof repo_key !== 'string' || !validRepoKey(repo_key)) {
      res.status(400).json({ error: 'Invalid repo_key' });
      return;
    }
    if (!['view', 'readme', 'open_github', 'skip'].includes(type)) {
      res.status(400).json({ error: 'Invalid interaction type' });
      return;
    }
    const dwell = Number.isFinite(Number(dwell_ms)) ? Math.min(600_000, Math.max(0, Number(dwell_ms))) : undefined;
    await recordInteraction(req.user!.id, repo_key.toLowerCase(), type, dwell);
    res.status(204).end();
  } catch (e) {
    console.error('[interactions]', e);
    res.status(500).json({ error: 'Failed to record interaction' });
  }
});
