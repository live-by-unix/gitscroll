import { Hono, type Context, type Next } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { initEnv, type FunctionsEnv } from '../lib/env.js';
import { verifyToken, type AuthUser } from '../lib/auth.js';
import {
  getRepo, searchRepos, repoKey, topLanguages, getCachedRepoDTOs,
  type RepoDTO, type SearchParams,
} from '../lib/github.js';
import { buildUserVector, rankRepos, type UserVector } from '../lib/recommend.js';
import {
  ensureProfile, getProfileByUsername, setReaction, setSaved, addComment,
  listComments, listReplies, updateComment, deleteComment, setCommentReaction,
  recordInteraction, markServed, servedKeys, attachUserState, repoCounts,
  sanitizeUsername, type Profile, type CommentRow,
} from '../lib/social.js';
import { query, queryOne, healthCheck } from '../lib/db.js';

type Vars = { user: AuthUser | null };
const app = new Hono<{ Bindings: FunctionsEnv; Variables: Vars }>();

// ---------- middleware ----------

app.use('*', async (c, next) => {
  initEnv(c.env);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  await next();
});

const buckets = new Map<string, { count: number; reset: number }>();
app.use('*', async (c, next) => {
  const ip = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0] ?? 'unknown';
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b || b.reset < now) {
    b = { count: 0, reset: now + 60_000 };
    buckets.set(ip, b);
    if (buckets.size > 10_000) buckets.clear();
  }
  b.count++;
  if (b.count > 600) return c.json({ error: 'Rate limit exceeded' }, 429);
  await next();
});

async function optionalAuth(c: Context<{ Bindings: FunctionsEnv; Variables: Vars }>, next: Next) {
  const header = c.req.header('authorization');
  c.set('user', header?.startsWith('Bearer ') ? await verifyToken(header.slice(7)) : null);
  await next();
}

async function requireAuth(c: Context<{ Bindings: FunctionsEnv; Variables: Vars }>, next: Next) {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Authentication required' }, 401);
  await next();
}

// Populate c.get('user') for every route; requireAuth enforces presence.
app.use('*', optionalAuth);

// ---------- helpers ----------

function actorId(c: Context<{ Bindings: FunctionsEnv; Variables: Vars }>): string {
  const user = c.get('user');
  if (user) return user.id;
  const anon = c.req.header('x-anon-id');
  return anon && /^[a-zA-Z0-9-]{8,64}$/.test(anon) ? `anon:${anon}` : 'anon:unknown';
}

function parsePage(v: string | undefined): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function parseCursor(v: string | undefined): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const REPO_KEY_RE = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;
function validRepoKey(k: string): boolean {
  return REPO_KEY_RE.test(k) && !k.includes('..');
}

async function repoOr404(c: Context, owner: string, name: string, readme = false) {
  const repo = await getRepo(owner, name, { readme });
  if (!repo) {
    c.json({ error: 'Repository not found' }, 404);
    return null;
  }
  return repo;
}

function searchParamsFromQuery(c: Context): SearchParams {
  const q = c.req.query();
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

async function jsonBody(c: Context): Promise<Record<string, unknown>> {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
}

// ---------- public ----------

app.get('/health', async (c) => {
  try {
    const ok = await healthCheck();
    return c.json({ ok, service: 'gitscroll-api' });
  } catch {
    return c.json({ ok: false }, 503);
  }
});

app.get('/meta/languages', async (c) => {
  try {
    const langs = await topLanguages(40);
    return c.json({ languages: langs });
  } catch {
    return c.json({ languages: [] });
  }
});

app.get('/feed/for-you', async (c) => {
  try {
    const page = parsePage(c.req.query('cursor'));
    const perPage = 12;
    const actor = actorId(c);
    const user = c.get('user');

    let vec: UserVector | null = null;
    let preferredLangs: string[] = [];
    let preferredTopics: string[] = [];
    if (user) {
      vec = await buildUserVector(user.id);
      preferredLangs = [...vec.langs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l]) => l);
      preferredTopics = [...vec.topics.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t]) => t);
    }

    const defaults = ['TypeScript', 'Python', 'Rust', 'Go', 'Swift', 'Kotlin'];
    const langs = preferredLangs.length ? preferredLangs : defaults;
    const topics = preferredTopics.length ? preferredTopics : ['cli', 'api', 'machine-learning', 'web-framework'];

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
    const fresh = candidates.filter((cc) => !served.has(cc.repo_key));
    const ranked = rankRepos(fresh, vec, { limit: perPage, seedSalt: `p${page}` });

    const items = ranked.slice(0, perPage);
    await markServed(actor, items.map((s) => s.repo.repo_key), 'for_you');
    const withState = await attachUserState(items.map((s) => s.repo), user?.id ?? null);

    return c.json({
      items: withState.map((r, i) => ({ ...r, score: items[i].score, reasons: items[i].reasons })),
      next_cursor: String(page + 1),
      has_more: items.length >= perPage - 2,
    });
  } catch (e) {
    console.error('[feed/for-you]', e);
    return c.json({ error: 'Failed to load feed', detail: e instanceof Error ? e.message : String(e) }, 502);
  }
});

app.get('/feed/trending', async (c) => {
  try {
    const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
    const result = await searchRepos({
      q: `stars:>300 pushed:>${since}`,
      sort: 'stars', order: 'desc',
      page: parsePage(c.req.query('cursor')), per_page: 20,
    });
    const withState = await attachUserState(result.items, c.get('user')?.id ?? null);
    return c.json({
      items: withState,
      next_cursor: String(result.page + 1),
      has_more: result.items.length === result.per_page,
      total: result.total,
    });
  } catch (e) {
    console.error('[feed/trending]', e);
    return c.json({ error: 'Failed to load trending' }, 502);
  }
});

app.get('/feed/explore', async (c) => {
  try {
    const params = searchParamsFromQuery(c);
    if (!params.q && !params.language && !params.topic) params.q = 'stars:>10';
    const result = await searchRepos(params);
    const withState = await attachUserState(result.items, c.get('user')?.id ?? null);
    return c.json({
      items: withState,
      next_cursor: String(result.page + 1),
      has_more: result.items.length === result.per_page,
      total: result.total,
    });
  } catch (e) {
    console.error('[feed/explore]', e);
    return c.json({ error: 'Failed to load explore' }, 502);
  }
});

app.get('/repos/search', async (c) => {
  try {
    const params = searchParamsFromQuery(c);
    const result = await searchRepos(params);
    const withState = await attachUserState(result.items, c.get('user')?.id ?? null);
    return c.json({
      items: withState,
      next_cursor: String(result.page + 1),
      has_more: result.items.length === result.per_page,
      total: result.total,
    });
  } catch (e) {
    console.error('[repos/search]', e);
    return c.json({ error: 'Search failed' }, 502);
  }
});

app.get('/repos/:owner/:name', async (c) => {
  try {
    const repo = await repoOr404(c, c.req.param('owner') ?? '', c.req.param('name') ?? '', true);
    if (!repo) return;
    const [withState, counts] = await Promise.all([
      attachUserState([repo], c.get('user')?.id ?? null),
      repoCounts(repo.repo_key),
    ]);
    return c.json({ repo: withState[0], counts });
  } catch (e) {
    console.error('[repos/:owner/:name]', e);
    return c.json({ error: 'Failed to load repository' }, 502);
  }
});

app.get('/repos/:owner/:name/counts', async (c) => {
  try {
    const key = repoKey(c.req.param('owner') ?? '', c.req.param('name') ?? '');
    const counts = await repoCounts(key);
    const state = await attachUserState([{ repo_key: key } as RepoDTO], c.get('user')?.id ?? null);
    return c.json({ counts, my_reaction: state[0].my_reaction, saved: state[0].saved });
  } catch (e) {
    console.error('[counts]', e);
    return c.json({ error: 'Failed to load counts' }, 500);
  }
});

app.get('/repos/:owner/:name/comments', async (c) => {
  try {
    const key = repoKey(c.req.param('owner') ?? '', c.req.param('name') ?? '');
    const cursor = parseCursor(c.req.query('cursor'));
    const roots = await listComments(key, c.get('user')?.id ?? null, cursor);
    const replies = await listReplies(roots.map((r) => r.id), c.get('user')?.id ?? null);
    const byParent = new Map<string, CommentRow[]>();
    for (const r of replies) {
      if (!r.parent_id) continue;
      const arr = byParent.get(r.parent_id) ?? [];
      arr.push(r);
      byParent.set(r.parent_id, arr);
    }
    return c.json({
      comments: roots.map((cm) => ({ ...cm, replies: byParent.get(cm.id) ?? [] })),
      next_cursor: roots.length === 20 ? roots[roots.length - 1].created_at : null,
    });
  } catch (e) {
    console.error('[comments]', e);
    return c.json({ error: 'Failed to load comments' }, 500);
  }
});

app.get('/users/:username', async (c) => {
  try {
    const profile = await getProfileByUsername(c.req.param('username') ?? '');
    if (!profile) return c.json({ error: 'User not found' }, 404);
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
    return c.json({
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
    return c.json({ error: 'Failed to load profile' }, 500);
  }
});

// ---------- authenticated ----------

app.get('/me', requireAuth, async (c) => {
  try {
    const user = c.get('user')!;
    const profile = await ensureProfile(user);
    return c.json({ user: { id: user.id, email: user.email, name: user.name }, profile });
  } catch (e) {
    console.error('[me]', e);
    return c.json({ error: 'Failed to load session' }, 500);
  }
});

app.patch('/me/profile', requireAuth, async (c) => {
  try {
    const user = c.get('user')!;
    const profile = await ensureProfile(user);
    const b = await jsonBody(c);
    const username = typeof b.username === 'string' ? sanitizeUsername(b.username) : profile.username;
    if (typeof b.username === 'string' && !username) {
      return c.json({ error: 'Invalid username (2-32 chars: a-z 0-9 _ -)' }, 400);
    }
    const displayName = typeof b.display_name === 'string' ? b.display_name.slice(0, 80) : profile.display_name;
    const bio = typeof b.bio === 'string' ? b.bio.slice(0, 500) : profile.bio;
    const avatarUrl = typeof b.avatar_url === 'string' && /^https:\/\//.test(b.avatar_url) ? b.avatar_url.slice(0, 500) : profile.avatar_url;
    const showSaved = typeof b.show_saved === 'boolean' ? b.show_saved : profile.show_saved;
    const settings =
      b.settings && typeof b.settings === 'object' && !Array.isArray(b.settings)
        ? { ...profile.settings, ...(b.settings as Record<string, unknown>) }
        : profile.settings;

    if (username !== profile.username) {
      const clash = await queryOne('select 1 from gitscroll.profiles where lower(username)=lower($1) and user_id<>$2', [username, profile.user_id]);
      if (clash) return c.json({ error: 'Username already taken' }, 409);
    }

    const updated = await queryOne<Profile>(
      `update gitscroll.profiles set username=$2, display_name=$3, bio=$4, avatar_url=$5,
        show_saved=$6, settings=$7, updated_at=now() where user_id=$1 returning *`,
      [profile.user_id, username, displayName, bio, avatarUrl, showSaved, JSON.stringify(settings)],
    );
    return c.json({ profile: updated });
  } catch (e) {
    console.error('[me/profile]', e);
    return c.json({ error: 'Failed to update profile' }, 500);
  }
});

app.put('/repos/:owner/:name/reaction', requireAuth, async (c) => {
  try {
    const key = repoKey(c.req.param('owner') ?? '', c.req.param('name') ?? '');
    const b = await jsonBody(c);
    const type = b.type;
    if (type !== null && type !== undefined && type !== 'like' && type !== 'dislike') {
      return c.json({ error: 'type must be like, dislike, or null' }, 400);
    }
    const result = await setReaction(c.get('user')!.id, key, (type ?? null) as 'like' | 'dislike' | null);
    const counts = await repoCounts(key);
    return c.json({ ...result, counts });
  } catch (e) {
    console.error('[reaction]', e);
    return c.json({ error: 'Failed to update reaction' }, 500);
  }
});

app.put('/repos/:owner/:name/save', requireAuth, async (c) => {
  try {
    const key = repoKey(c.req.param('owner') ?? '', c.req.param('name') ?? '');
    const b = await jsonBody(c);
    const saved = b.saved === true;
    await setSaved(c.get('user')!.id, key, saved);
    return c.json({ saved });
  } catch (e) {
    console.error('[save]', e);
    return c.json({ error: 'Failed to update save' }, 500);
  }
});

app.get('/me/saved', requireAuth, async (c) => {
  try {
    const cursor = parseCursor(c.req.query('cursor'));
    const rows = await query<{ repo_key: string; created_at: string }>(
      `select repo_key, created_at from gitscroll.saves where user_id=$1
       and ($2::timestamptz is null or created_at < $2::timestamptz)
       order by created_at desc limit 20`,
      [c.get('user')!.id, cursor],
    );
    const byKey = await getCachedRepoDTOs(rows.map((r) => r.repo_key));
    const items = rows.map((r) => byKey.get(r.repo_key)).filter((d): d is RepoDTO => d !== undefined);
    return c.json({
      items: await attachUserState(items, c.get('user')!.id),
      next_cursor: rows.length === 20 ? rows[rows.length - 1].created_at : null,
    });
  } catch (e) {
    console.error('[me/saved]', e);
    return c.json({ error: 'Failed to load saved repos' }, 500);
  }
});

app.post('/repos/:owner/:name/comments', requireAuth, async (c) => {
  try {
    const key = repoKey(c.req.param('owner') ?? '', c.req.param('name') ?? '');
    const b = await jsonBody(c);
    const body = typeof b.body === 'string' ? b.body : '';
    const parentId = typeof b.parent_id === 'string' ? b.parent_id : null;
    const result = await addComment(c.get('user')!.id, key, body, parentId);
    if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    await recordInteraction(c.get('user')!.id, key, 'comment');
    return c.json({ id: result.id }, 201);
  } catch (e) {
    console.error('[add comment]', e);
    return c.json({ error: 'Failed to post comment' }, 500);
  }
});

app.patch('/comments/:id', requireAuth, async (c) => {
  try {
    const b = await jsonBody(c);
    const body = typeof b.body === 'string' ? b.body : '';
    const result = await updateComment(c.get('user')!.id, c.req.param('id') ?? '', body);
    if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    return c.json({ ok: true });
  } catch (e) {
    console.error('[edit comment]', e);
    return c.json({ error: 'Failed to update comment' }, 500);
  }
});

app.delete('/comments/:id', requireAuth, async (c) => {
  try {
    const result = await deleteComment(c.get('user')!.id, c.req.param('id') ?? '');
    if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode);
    return c.json({ ok: true });
  } catch (e) {
    console.error('[delete comment]', e);
    return c.json({ error: 'Failed to delete comment' }, 500);
  }
});

app.put('/comments/:id/reaction', requireAuth, async (c) => {
  try {
    const b = await jsonBody(c);
    const type = b.type;
    if (type !== null && type !== undefined && type !== 'like' && type !== 'dislike') {
      return c.json({ error: 'type must be like, dislike, or null' }, 400);
    }
    const result = await setCommentReaction(c.get('user')!.id, c.req.param('id') ?? '', (type ?? null) as 'like' | 'dislike' | null);
    return c.json(result);
  } catch (e) {
    console.error('[comment reaction]', e);
    return c.json({ error: 'Failed to update reaction' }, 500);
  }
});

app.post('/interactions', requireAuth, async (c) => {
  try {
    const b = await jsonBody(c);
    const { repo_key, type, dwell_ms } = b;
    if (typeof repo_key !== 'string' || !validRepoKey(repo_key)) {
      return c.json({ error: 'Invalid repo_key' }, 400);
    }
    if (!['view', 'readme', 'open_github', 'skip'].includes(String(type))) {
      return c.json({ error: 'Invalid interaction type' }, 400);
    }
    const dwell = Number.isFinite(Number(dwell_ms)) ? Math.min(600_000, Math.max(0, Number(dwell_ms))) : undefined;
    await recordInteraction(c.get('user')!.id, repo_key.toLowerCase(), String(type) as 'view' | 'readme' | 'open_github' | 'skip', dwell);
    return c.body(null, 204);
  } catch (e) {
    console.error('[interactions]', e);
    return c.json({ error: 'Failed to record interaction' }, 500);
  }
});

app.all('*', (c) => c.json({ error: 'Not found' }, 404));

export const onRequest = (context: { request: Request; env: FunctionsEnv }) => {
  // Pages passes the full path (/api/...); the Hono app routes are unprefixed.
  const url = new URL(context.request.url);
  url.pathname = url.pathname.replace(/^\/api/, '') || '/';
  const req = new Request(url, context.request);
  return app.fetch(req, context.env);
};
