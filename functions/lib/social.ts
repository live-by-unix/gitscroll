import { query, queryOne } from './db.js';
import type { AuthUser } from './auth.js';
import type { RepoDTO } from './github.js';

export interface Profile {
  user_id: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  settings: Record<string, unknown>;
  show_saved: boolean;
  created_at: string;
  updated_at: string;
}

const USERNAME_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

export function sanitizeUsername(u: string): string | null {
  const v = u.trim().toLowerCase();
  return USERNAME_RE.test(v) ? v : null;
}

function baseUsername(user: AuthUser): string {
  const fromEmail = user.email?.split('@')[0] ?? 'user';
  const fromName = user.name?.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ?? '';
  const raw = (fromName || fromEmail).replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'user';
  return raw.slice(0, 24);
}

/** Get or create the app profile for an authenticated user. */
export async function ensureProfile(user: AuthUser): Promise<Profile> {
  const existing = await queryOne<Profile>('select * from gitscroll.profiles where user_id = $1', [user.id]);
  if (existing) return existing;

  const base = baseUsername(user);
  for (let i = 0; i < 10; i++) {
    const candidate = i === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const row = await queryOne<Profile>(
        `insert into gitscroll.profiles (user_id, username, display_name, avatar_url)
         values ($1, $2, $3, $4)
         on conflict (user_id) do update set updated_at = now()
         returning *`,
        [user.id, candidate, user.name ?? null, null],
      );
      if (row) return row;
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (!msg.includes('username') && !msg.includes('unique')) throw e;
      // username collision, retry with suffix
    }
  }
  // Last resort: uuid-suffixed
  const row = await queryOne<Profile>(
    `insert into gitscroll.profiles (user_id, username, display_name)
     values ($1, $2, $3)
     on conflict (user_id) do update set updated_at = now()
     returning *`,
    [user.id, `${base}-${user.id.slice(0, 8)}`, user.name ?? null],
  );
  if (!row) throw new Error('Failed to create profile');
  return row;
}

export async function getProfileByUsername(username: string): Promise<(Profile & { email?: never }) | null> {
  return queryOne<Profile>('select * from gitscroll.profiles where lower(username) = lower($1)', [username]);
}

export type ReactionType = 'like' | 'dislike';

/**
 * Set a reaction. Passing the same type toggles it off; a different type
 * replaces it. Returns the new state.
 *
 * Runs as a single statement (data-modifying CTEs are atomic), since the
 * Neon HTTP driver has no interactive transactions.
 */
export async function setReaction(
  userId: string,
  repoKey: string,
  type: ReactionType | null,
): Promise<{ reaction: ReactionType | null }> {
  const row = await queryOne<{ prev_type: string | null }>(
    `with cur as (
       select type from gitscroll.reactions where user_id = $1 and repo_key = $2
     ),
     del as (
       delete from gitscroll.reactions r
       where r.user_id = $1 and r.repo_key = $2
         and ($3::text is null or (select type from cur) = $3)
       returning 1
     ),
     ups as (
       insert into gitscroll.reactions (user_id, repo_key, type)
       select $1, $2, $3::text
       where $3::text is not null
         and not exists (select 1 from del)
         and coalesce((select type from cur), '') is distinct from $3
       on conflict (user_id, repo_key) do update set type = excluded.type, updated_at = now()
       returning type
     )
     select (select type from cur) as prev_type`,
    [userId, repoKey, type],
  );
  const prev = (row?.prev_type ?? null) as ReactionType | null;
  return { reaction: type === null || prev === type ? null : type };
}

export async function setSaved(userId: string, repoKey: string, saved: boolean): Promise<boolean> {
  if (saved) {
    await query(
      'insert into gitscroll.saves (user_id, repo_key) values ($1,$2) on conflict do nothing',
      [userId, repoKey],
    );
  } else {
    await query('delete from gitscroll.saves where user_id = $1 and repo_key = $2', [userId, repoKey]);
  }
  return saved;
}

export const MAX_COMMENT_DEPTH = 3;

async function commentDepth(commentId: string): Promise<number> {
  let depth = 0;
  let cur: string | null = commentId;
  while (cur && depth < 10) {
    const row: { parent_id: string | null } | null = await queryOne<{ parent_id: string | null }>(
      'select parent_id from gitscroll.comments where id = $1',
      [cur],
    );
    if (!row?.parent_id) break;
    depth++;
    cur = row.parent_id;
  }
  return depth;
}

export async function addComment(
  userId: string,
  repoKey: string,
  body: string,
  parentId: string | null,
): Promise<{ id: string } | { error: string; status: number }> {
  const text = body.trim();
  if (!text || text.length > 5000) return { error: 'Comment must be 1-5000 characters', status: 400 };

  if (parentId) {
    const parent = await queryOne<{ id: string; repo_key: string; deleted_at: string | null }>(
      'select id, repo_key, deleted_at from gitscroll.comments where id = $1',
      [parentId],
    );
    if (!parent || parent.repo_key !== repoKey) return { error: 'Parent comment not found', status: 404 };
    if (parent.deleted_at) return { error: 'Cannot reply to a deleted comment', status: 400 };
    const depth = await commentDepth(parentId);
    if (depth + 1 >= MAX_COMMENT_DEPTH) {
      return { error: `Replies are limited to ${MAX_COMMENT_DEPTH} levels`, status: 400 };
    }
  }

  const row = await queryOne<{ id: string }>(
    'insert into gitscroll.comments (repo_key, user_id, parent_id, body) values ($1,$2,$3,$4) returning id',
    [repoKey, userId, parentId, text],
  );
  return { id: row!.id };
}

export interface CommentRow {
  id: string;
  repo_key: string;
  user_id: string;
  parent_id: string | null;
  body: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  author_email?: string;
  likes: number;
  dislikes: number;
  my_reaction: string | null;
}

export async function listComments(
  repoKey: string,
  userId: string | null,
  cursor: string | null,
  limit = 20,
): Promise<CommentRow[]> {
  // Cursor = created_at ISO of last seen root-level comment
  const rows = await query<CommentRow>(
    `select c.id, c.repo_key, c.user_id, c.parent_id, c.body, c.created_at, c.updated_at, c.deleted_at,
            p.username, p.display_name, p.avatar_url,
            coalesce(cr.likes,0)::int as likes, coalesce(cr.dislikes,0)::int as dislikes,
            (select type from gitscroll.comment_reactions mr where mr.comment_id = c.id and mr.user_id = $2) as my_reaction
     from gitscroll.comments c
     join gitscroll.profiles p on p.user_id = c.user_id
     left join lateral (
       select count(*) filter (where type='like') as likes,
              count(*) filter (where type='dislike') as dislikes
       from gitscroll.comment_reactions r where r.comment_id = c.id
     ) cr on true
     where c.repo_key = $1 and c.parent_id is null and c.deleted_at is null
       and ($3::timestamptz is null or c.created_at < $3::timestamptz)
     order by c.created_at desc
     limit $4`,
    [repoKey, userId, cursor, limit],
  );
  return rows;
}

export async function listReplies(rootIds: string[], userId: string | null): Promise<CommentRow[]> {
  if (!rootIds.length) return [];
  // Recursive CTE: all descendants of the given root comments
  return query<CommentRow>(
    `with recursive tree as (
       select c.*, 1 as lvl from gitscroll.comments c where c.parent_id = any($1::uuid[])
       union all
       select c.*, t.lvl + 1 from gitscroll.comments c
       join tree t on c.parent_id = t.id
       where t.lvl < ${MAX_COMMENT_DEPTH} and c.deleted_at is null
     )
     select t.id, t.repo_key, t.user_id, t.parent_id, t.body, t.created_at, t.updated_at, t.deleted_at,
            p.username, p.display_name, p.avatar_url,
            coalesce(cr.likes,0)::int as likes, coalesce(cr.dislikes,0)::int as dislikes,
            (select type from gitscroll.comment_reactions mr where mr.comment_id = t.id and mr.user_id = $2) as my_reaction
     from tree t
     join gitscroll.profiles p on p.user_id = t.user_id
     left join lateral (
       select count(*) filter (where type='like') as likes,
              count(*) filter (where type='dislike') as dislikes
       from gitscroll.comment_reactions r where r.comment_id = t.id
     ) cr on true
     where t.deleted_at is null
     order by t.created_at asc`,
    [rootIds, userId],
  );
}

type MutationResult = { ok: true } | { error: string; status: number };

export async function updateComment(userId: string, commentId: string, body: string): Promise<MutationResult> {
  const text = body.trim();
  if (!text || text.length > 5000) return { error: 'Comment must be 1-5000 characters', status: 400 } as const;
  const row = await queryOne(
    `update gitscroll.comments set body = $3, updated_at = now()
     where id = $1 and user_id = $2 and deleted_at is null returning id`,
    [commentId, userId, text],
  );
  if (!row) return { error: 'Comment not found', status: 404 } as const;
  return { ok: true } as const;
}

export async function deleteComment(userId: string, commentId: string): Promise<MutationResult> {
  const row = await queryOne(
    `update gitscroll.comments set deleted_at = now()
     where id = $1 and user_id = $2 and deleted_at is null returning id`,
    [commentId, userId],
  );
  if (!row) return { error: 'Comment not found', status: 404 } as const;
  return { ok: true } as const;
}

export async function setCommentReaction(
  userId: string,
  commentId: string,
  type: ReactionType | null,
) {
  const existing = await queryOne<{ type: string }>(
    'select type from gitscroll.comment_reactions where comment_id = $1 and user_id = $2',
    [commentId, userId],
  );
  const cur = existing?.type as ReactionType | undefined;
  if (type === null || cur === type) {
    await query('delete from gitscroll.comment_reactions where comment_id = $1 and user_id = $2', [commentId, userId]);
    return { reaction: null };
  }
  await query(
    `insert into gitscroll.comment_reactions (comment_id, user_id, type) values ($1,$2,$3)
     on conflict (comment_id, user_id) do update set type = excluded.type`,
    [commentId, userId, type],
  );
  return { reaction: type };
}

export async function recordInteraction(
  userId: string,
  repoKey: string,
  type: 'view' | 'readme' | 'open_github' | 'skip' | 'comment',
  dwellMs?: number,
) {
  await query(
    'insert into gitscroll.interactions (user_id, repo_key, type, dwell_ms) values ($1,$2,$3,$4)',
    [userId, repoKey, type, dwellMs ?? null],
  );
}

/** Mark repos as served in a feed for an actor (user id or 'anon:<id>'). */
export async function markServed(actor: string, repoKeys: string[], feed: string) {
  if (!repoKeys.length) return;
  const values: string[] = [];
  const params: unknown[] = [];
  repoKeys.forEach((k, i) => {
    const b = i * 3;
    values.push(`($${b + 1},$${b + 2},$${b + 3})`);
    params.push(actor, k, feed);
  });
  await query(
    `insert into gitscroll.served (actor, repo_key, feed) values ${values.join(',')}
     on conflict do nothing`,
    params,
  );
}

export async function servedKeys(actor: string, feed: string): Promise<Set<string>> {
  const rows = await query<{ repo_key: string }>(
    'select repo_key from gitscroll.served where actor = $1 and feed = $2',
    [actor, feed],
  );
  return new Set(rows.map((r) => r.repo_key));
}

/** Attach per-user state (reaction/save) to a batch of repos. */
export async function attachUserState(repos: RepoDTO[], userId: string | null) {
  if (!userId || !repos.length) {
    return repos.map((r) => ({ ...r, my_reaction: null as string | null, saved: false }));
  }
  const keys = repos.map((r) => r.repo_key);
  const [reactions, saves] = await Promise.all([
    query<{ repo_key: string; type: string }>(
      'select repo_key, type from gitscroll.reactions where user_id = $1 and repo_key = any($2)',
      [userId, keys],
    ),
    query<{ repo_key: string }>(
      'select repo_key from gitscroll.saves where user_id = $1 and repo_key = any($2)',
      [userId, keys],
    ),
  ]);
  const rMap = new Map(reactions.map((r) => [r.repo_key, r.type]));
  const sSet = new Set(saves.map((s) => s.repo_key));
  return repos.map((r) => ({ ...r, my_reaction: rMap.get(r.repo_key) ?? null, saved: sSet.has(r.repo_key) }));
}

export async function repoCounts(repoKey: string) {
  const row = await queryOne<{ likes: number; dislikes: number; saves: number; comments: number }>(
    `select
       (select count(*) from gitscroll.reactions where repo_key = $1 and type='like')::int as likes,
       (select count(*) from gitscroll.reactions where repo_key = $1 and type='dislike')::int as dislikes,
       (select count(*) from gitscroll.saves where repo_key = $1)::int as saves,
       (select count(*) from gitscroll.comments where repo_key = $1 and deleted_at is null)::int as comments`,
    [repoKey],
  );
  return row ?? { likes: 0, dislikes: 0, saves: 0, comments: 0 };
}
