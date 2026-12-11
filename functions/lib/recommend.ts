import { query } from './db.js';
import type { RepoDTO } from './github.js';

/**
 * Adaptive recommendation engine.
 *
 * Conventional weighted scoring (not ML):
 *  - Builds a per-user interest vector over languages and topics from
 *    recorded interactions (likes, saves, views, skips, comments...).
 *  - Scores candidate repos by similarity to that vector plus freshness
 *    and popularity terms, with exploration noise and diversity reranking.
 */

export const SIGNAL_WEIGHTS = {
  like: 5,
  dislike: -8,
  save: 8,
  open_github: 5,
  readme: 3,
  view: 2, // only counted when dwell_ms >= MIN_VIEW_DWELL_MS
  comment: 3,
  skip: -1,
} as const;

export const MIN_VIEW_DWELL_MS = 4000;

export interface UserVector {
  /** language (lowercased) -> summed weight */
  langs: Map<string, number>;
  /** topic (lowercased) -> summed weight */
  topics: Map<string, number>;
  /** repo_keys the user disliked or repeatedly skipped */
  negative: Set<string>;
  /** repo_keys already interacted with positively (for suppression/exploration) */
  seen: Set<string>;
  totalInteractions: number;
}

const norm = (s: string) => s.trim().toLowerCase();

function bump(map: Map<string, number>, key: string, delta: number) {
  if (!key) return;
  map.set(key, (map.get(key) ?? 0) + delta);
}

/** Aggregate interaction rows + repo features into a user interest vector. */
export async function buildUserVector(userId: string): Promise<UserVector> {
  const vec: UserVector = {
    langs: new Map(), topics: new Map(),
    negative: new Set(), seen: new Set(), totalInteractions: 0,
  };

  const rows = await query<{
    repo_key: string; type: string; dwell_ms: number | null;
    language: string | null; topics: unknown;
    stargazers_count: number; created_at: string | null; pushed_at: string | null;
  }>(
    `select i.repo_key, i.type, i.dwell_ms, c.language, c.topics
     from gitscroll.interactions i
     left join gitscroll.repo_cache c on c.repo_key = i.repo_key
     where i.user_id = $1`,
    [userId],
  );

  // Reactions and saves live in their own tables; read them too.
  const reactions = await query<{ repo_key: string; type: string }>(
    'select repo_key, type from gitscroll.reactions where user_id = $1',
    [userId],
  );
  const saves = await query<{ repo_key: string }>(
    'select repo_key from gitscroll.saves where user_id = $1',
    [userId],
  );
  const comments = await query<{ repo_key: string }>(
    'select distinct repo_key from gitscroll.comments where user_id = $1 and deleted_at is null',
    [userId],
  );

  const repoMeta = new Map<string, { language: string | null; topics: string[] }>();
  for (const r of rows) {
    repoMeta.set(r.repo_key, {
      language: r.language,
      topics: Array.isArray(r.topics) ? (r.topics as string[]) : [],
    });
  }
  const extraKeys = [...reactions.map((r) => r.repo_key), ...saves.map((s) => s.repo_key), ...comments.map((c) => c.repo_key)];
  const missing = [...new Set(extraKeys)].filter((k) => !repoMeta.has(k));
  if (missing.length) {
    const metas = await query<{ repo_key: string; language: string | null; topics: unknown }>(
      'select repo_key, language, topics from gitscroll.repo_cache where repo_key = any($1)',
      [missing],
    );
    for (const m of metas) {
      repoMeta.set(m.repo_key, {
        language: m.language,
        topics: Array.isArray(m.topics) ? (m.topics as string[]) : [],
      });
    }
  }

  const apply = (repoKey: string, type: keyof typeof SIGNAL_WEIGHTS, dwellMs?: number | null) => {
    let w: number = SIGNAL_WEIGHTS[type];
    if (type === 'view' && (dwellMs ?? 0) < MIN_VIEW_DWELL_MS) w = 0;
    if (w === 0) return;
    vec.totalInteractions++;
    const meta = repoMeta.get(repoKey);
    if (meta?.language) bump(vec.langs, norm(meta.language), w);
    for (const t of meta?.topics ?? []) bump(vec.topics, norm(t), w);
    if (w < 0) vec.negative.add(repoKey);
    else vec.seen.add(repoKey);
  };

  for (const r of rows) apply(r.repo_key, r.type as keyof typeof SIGNAL_WEIGHTS, r.dwell_ms);
  for (const r of reactions) apply(r.repo_key, r.type === 'dislike' ? 'dislike' : 'like');
  for (const s of saves) apply(s.repo_key, 'save');
  for (const c of comments) apply(c.repo_key, 'comment');

  return vec;
}

export interface ScoredRepo {
  repo: RepoDTO;
  score: number;
  reasons: string[];
}

const POPULARITY_WEIGHT = 0.9;
const FRESHNESS_WEIGHT = 0.6;
const EXPLORATION_NOISE = 0.8;

/** Deterministic pseudo-random in [0,1) from a string seed. */
function seededNoise(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

export function scoreRepo(repo: RepoDTO, vec: UserVector | null, seedSalt = ''): ScoredRepo {
  const reasons: string[] = [];
  let score = 0;

  if (vec && vec.totalInteractions > 0) {
    // Language similarity
    if (repo.language) {
      const lw = vec.langs.get(norm(repo.language)) ?? 0;
      if (lw !== 0) {
        score += lw * 1.4;
        if (lw > 0) reasons.push(`because you like ${repo.language}`);
      }
    }
    // Topic similarity: sum of positive topic weights, capped
    let topicScore = 0;
    const matched: string[] = [];
    for (const t of repo.topics ?? []) {
      const w = vec.topics.get(norm(t)) ?? 0;
      if (w > 0) {
        topicScore += w;
        matched.push(t);
      } else if (w < 0) {
        topicScore += w * 0.7;
      }
    }
    topicScore = Math.tanh(topicScore / 12) * 14;
    score += topicScore;
    if (matched.length) reasons.push(`topics you follow: ${matched.slice(0, 2).join(', ')}`);

    // Negative signals
    if (vec.negative.has(repo.repo_key)) {
      score -= 60;
      reasons.push('you reacted negatively to this');
    }
  }

  // Popularity (dampened log)
  const pop = Math.log10(repo.stars + 1) * POPULARITY_WEIGHT * 2.2;
  score += pop;

  // Freshness: pushed within 30 days helps
  if (repo.pushed_at) {
    const days = (Date.now() - new Date(repo.pushed_at).getTime()) / 86_400_000;
    if (days < 30) {
      const fresh = (1 - days / 30) * FRESHNESS_WEIGHT * 3;
      score += fresh;
    }
  }

  // Exploration noise keeps the feed from collapsing into a narrow cluster
  score += (seededNoise(repo.repo_key + seedSalt) - 0.5) * 2 * EXPLORATION_NOISE;

  return { repo, score, reasons };
}

/** Rank repos, suppress known-negatives, and enforce per-feed diversity. */
export function rankRepos(
  repos: RepoDTO[],
  vec: UserVector | null,
  opts: { limit: number; seedSalt?: string; suppressSeen?: boolean },
): ScoredRepo[] {
  let scored = repos.map((r) => scoreRepo(r, vec, opts.seedSalt ?? ''));
  if (vec?.negative.size) {
    scored = scored.filter((s) => !vec.negative.has(s.repo.repo_key) || s.score > 0);
  }
  scored.sort((a, b) => b.score - a.score);

  // Diversity: limit consecutive repos sharing the same primary topic/language
  const result: ScoredRepo[] = [];
  const recentKeys = new Set<string>();
  for (const s of scored) {
    if (result.length >= opts.limit) break;
    const sig = `${s.repo.language ?? ''}:${(s.repo.topics ?? [])[0] ?? ''}`;
    if (recentKeys.has(sig) && result.length > 3) continue;
    recentKeys.add(sig);
    result.push(s);
  }
  // If diversity filtering starved the list, fill from the remainder
  if (result.length < opts.limit) {
    for (const s of scored) {
      if (result.length >= opts.limit) break;
      if (!result.includes(s)) result.push(s);
    }
  }
  return result.slice(0, opts.limit);
}
