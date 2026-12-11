import { config } from './config.js';
import { query, queryOne } from './db.js';

export interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string; avatar_url: string; type: string };
  description: string | null;
  html_url: string;
  homepage: string | null;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  watchers_count: number;
  topics: string[];
  created_at: string;
  updated_at: string;
  pushed_at: string;
}

export interface RepoDTO {
  repo_key: string;
  owner: string;
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  homepage: string | null;
  language: string | null;
  language_color: string | null;
  stars: number;
  forks: number;
  open_issues: number;
  topics: string[];
  created_at: string | null;
  updated_at: string | null;
  pushed_at: string | null;
  owner_avatar_url: string | null;
  owner_type: string | null;
  readme: string | null;
  readme_html_url: string | null;
  fetched_at: string | null;
}

export class GitHubError extends Error {
  constructor(
    message: string,
    public status: number,
    public retryAfter?: number,
  ) {
    super(message);
  }
}

const BASE = 'https://api.github.com';
const memoryCache = new Map<string, { data: unknown; expires: number }>();

function cacheGet<T>(key: string): T | null {
  const hit = memoryCache.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return hit.data as T;
}

function cacheSet(key: string, data: unknown, ttlMs: number) {
  memoryCache.set(key, { data, expires: Date.now() + ttlMs });
  if (memoryCache.size > 500) {
    const oldest = memoryCache.keys().next().value;
    if (oldest) memoryCache.delete(oldest);
  }
}

async function ghFetch<T>(path: string, opts: { ttlMs?: number; raw?: boolean } = {}): Promise<T> {
  const cacheKey = `gh:${path}`;
  if (opts.ttlMs) {
    const hit = cacheGet<T>(cacheKey);
    if (hit !== null) return hit;
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'gitscroll',
  };
  if (config.githubToken) headers.Authorization = `Bearer ${config.githubToken}`;
  if (opts.raw) headers.Accept = 'application/vnd.github.raw+json';

  const res = await fetch(`${BASE}${path}`, { headers });

  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    const reset = res.headers.get('x-ratelimit-reset');
    const retryAfter = reset ? Math.max(1, Number(reset) - Math.floor(Date.now() / 1000)) : 60;
    throw new GitHubError(
      `GitHub rate limit${remaining === '0' ? ' exceeded' : ''}`,
      res.status,
      Number.isFinite(retryAfter) ? retryAfter : 60,
    );
  }
  if (res.status === 404) throw new GitHubError('Not found', 404);
  if (!res.ok) throw new GitHubError(`GitHub API error ${res.status}`, res.status);

  const data = opts.raw ? await res.text() : ((await res.json()) as T);
  if (opts.ttlMs) cacheSet(cacheKey, data, opts.ttlMs);
  return data as T;
}

// Well-known GitHub language colors
const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: '#3178c6', JavaScript: '#f1e05a', Python: '#3572A5', Rust: '#dea584',
  Go: '#00ADD8', Java: '#b07219', C: '#555555', 'C++': '#f34b7d', 'C#': '#178600',
  Ruby: '#701516', PHP: '#4F5D95', Swift: '#F05138', Kotlin: '#A97BFF',
  HTML: '#e34c26', CSS: '#563d7c', SCSS: '#c6538c', Shell: '#89e051',
  Vue: '#41b883', Dart: '#00B4AB', Lua: '#000080', Zig: '#ec915c',
  Elixir: '#6e4a7e', Haskell: '#5e5086', Scala: '#c22d40', R: '#198CE7',
  'Jupyter Notebook': '#DA5B0B', Dockerfile: '#384d54', Makefile: '#427819',
  Astro: '#ff5a03', Svelte: '#ff3e00', MDX: '#fcb32c', Solidity: '#AA6746',
};

export function languageColor(lang: string | null): string | null {
  if (!lang) return null;
  return LANGUAGE_COLORS[lang] ?? '#8b949e';
}

export function repoKey(owner: string, name: string): string {
  return `${owner}/${name}`.toLowerCase();
}

interface CacheRow {
  repo_key: string; owner: string; name: string; full_name: string;
  description: string | null; html_url: string | null; homepage: string | null;
  language: string | null; language_color: string | null;
  stargazers_count: number; forks_count: number; open_issues_count: number;
  topics: unknown; created_at: string | null; updated_at: string | null; pushed_at: string | null;
  owner_avatar_url: string | null; owner_type: string | null;
  readme: string | null; readme_html_url: string | null; readme_fetched_at: string | null; fetched_at: string | null;
}

function rowToDTO(r: CacheRow): RepoDTO {
  return {
    repo_key: r.repo_key,
    owner: r.owner,
    name: r.name,
    full_name: r.full_name,
    description: r.description,
    html_url: r.html_url ?? '',
    homepage: r.homepage,
    language: r.language,
    language_color: r.language_color,
    stars: r.stargazers_count,
    forks: r.forks_count,
    open_issues: r.open_issues_count,
    topics: Array.isArray(r.topics) ? (r.topics as string[]) : [],
    created_at: r.created_at,
    updated_at: r.updated_at,
    pushed_at: r.pushed_at,
    owner_avatar_url: r.owner_avatar_url,
    owner_type: r.owner_type,
    readme: r.readme,
    readme_html_url: r.readme_html_url,
    fetched_at: r.fetched_at,
  };
}

const UPSERT_COLS = `repo_key, owner, name, full_name, description, html_url, homepage, language,
  language_color, stargazers_count, forks_count, open_issues_count, watchers_count,
  topics, created_at, updated_at, pushed_at, owner_avatar_url, owner_type`;

const UPSERT_SET = `
  description = excluded.description,
  html_url = excluded.html_url,
  homepage = excluded.homepage,
  language = excluded.language,
  language_color = excluded.language_color,
  stargazers_count = excluded.stargazers_count,
  forks_count = excluded.forks_count,
  open_issues_count = excluded.open_issues_count,
  watchers_count = excluded.watchers_count,
  topics = excluded.topics,
  created_at = excluded.created_at,
  updated_at = excluded.updated_at,
  pushed_at = excluded.pushed_at,
  owner_avatar_url = excluded.owner_avatar_url,
  owner_type = excluded.owner_type,
  fetched_at = now(),
  expires_at = now() + interval '6 hours'
`;

const PARAMS_PER_REPO = 19;
// Keep each statement well under Postgres' parameter limit.
const CACHE_CHUNK = 40;

function repoParams(repo: GitHubRepo): unknown[] {
  const [owner, name] = repo.full_name.split('/');
  return [
    repoKey(owner, name), owner, name, repo.full_name, repo.description,
    repo.html_url, repo.homepage, repo.language, languageColor(repo.language),
    repo.stargazers_count, repo.forks_count, repo.open_issues_count,
    repo.watchers_count ?? 0, JSON.stringify(repo.topics ?? []),
    repo.created_at, repo.updated_at, repo.pushed_at,
    repo.owner?.avatar_url ?? null, repo.owner?.type ?? null,
  ];
}

/** Batch-upsert repos into repo_cache — one query per chunk, not per repo. */
export async function cacheRepos(repos: GitHubRepo[]): Promise<void> {
  for (let i = 0; i < repos.length; i += CACHE_CHUNK) {
    const chunk = repos.slice(i, i + CACHE_CHUNK);
    const values: string[] = [];
    const params: unknown[] = [];
    chunk.forEach((repo, j) => {
      const b = j * PARAMS_PER_REPO;
      const ph = Array.from({ length: PARAMS_PER_REPO }, (_, k) => `$${b + k + 1}`).join(',');
      values.push(`(${ph},now(), now() + interval '6 hours')`);
      params.push(...repoParams(repo));
    });
    await query(
      `insert into gitscroll.repo_cache (${UPSERT_COLS}, fetched_at, expires_at)
       values ${values.join(',')}
       on conflict (repo_key) do update set ${UPSERT_SET}`,
      params,
    );
  }
}

/** Fetch + cache a single repo; returns DTO with readme if cached. */
export async function getRepo(owner: string, name: string, opts: { readme?: boolean } = {}): Promise<RepoDTO | null> {
  const key = repoKey(owner, name);
  const cached = await queryOne<CacheRow>(
    'select * from gitscroll.repo_cache where repo_key = $1 and expires_at > now()',
    [key],
  );
  if (cached && (!opts.readme || cached.readme !== null || cached.readme_fetched_at)) {
    if (opts.readme && cached.readme === null && !cached.readme_fetched_at) {
      // fall through to fetch readme below
    } else {
      return rowToDTO(cached);
    }
  }

  let repo: GitHubRepo;
  try {
    repo = await ghFetch<GitHubRepo>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, { ttlMs: 300_000 });
  } catch (e) {
    if (e instanceof GitHubError && e.status === 404) return null;
    throw e;
  }
  await cacheRepos([repo]);

  if (opts.readme) {
    try {
      const readme = await ghFetch<string>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/readme`, { raw: true, ttlMs: 3_600_000 });
      await query(
        'update gitscroll.repo_cache set readme = $2, readme_fetched_at = now() where repo_key = $1',
        [key, typeof readme === 'string' ? readme.slice(0, 60_000) : null],
      );
    } catch {
      await query('update gitscroll.repo_cache set readme_fetched_at = now() where repo_key = $1', [key]);
    }
  }

  const row = await queryOne<CacheRow>('select * from gitscroll.repo_cache where repo_key = $1', [key]);
  return row ? rowToDTO(row) : null;
}

export interface SearchParams {
  q?: string;
  language?: string;
  topic?: string;
  sort?: 'stars' | 'updated' | 'created';
  order?: 'desc' | 'asc';
  page?: number;
  per_page?: number;
  created_after?: string; // ISO date for "new"
}

export interface SearchResult {
  items: RepoDTO[];
  total: number;
  page: number;
  per_page: number;
}

export async function searchRepos(params: SearchParams): Promise<SearchResult> {
  const page = Math.max(1, params.page ?? 1);
  const perPage = Math.min(50, Math.max(1, params.per_page ?? 20));
  const parts: string[] = [];
  if (params.q) parts.push(params.q);
  if (params.language) parts.push(`language:${params.language}`);
  if (params.topic) parts.push(`topic:${params.topic}`);
  if (params.created_after) parts.push(`created:>${params.created_after}`);
  const q = parts.join(' ') || 'stars:>10';
  const sort = params.sort ?? 'stars';
  const order = params.order ?? 'desc';

  const path = `/search/repositories?q=${encodeURIComponent(q)}&sort=${sort}&order=${order}&page=${page}&per_page=${perPage}`;
  const data = await ghFetch<{ total_count: number; items: GitHubRepo[] }>(path, { ttlMs: 60_000 });

  await cacheRepos(data.items);
  const keys = data.items.map((r) => repoKey(r.owner.login, r.name));
  const rows = keys.length
    ? await query<CacheRow>('select * from gitscroll.repo_cache where repo_key = any($1)', [keys])
    : [];
  const byKey = new Map(rows.map((r) => [r.repo_key, rowToDTO(r)]));
  // Fall back to mapping directly for items beyond the cached batch
  const items = data.items.map((r) => {
    const dto = byKey.get(repoKey(r.owner.login, r.name));
    if (dto) return dto;
    const [o, n] = r.full_name.split('/');
    return {
      repo_key: repoKey(o, n), owner: o, name: n, full_name: r.full_name,
      description: r.description, html_url: r.html_url, homepage: r.homepage,
      language: r.language, language_color: languageColor(r.language),
      stars: r.stargazers_count, forks: r.forks_count, open_issues: r.open_issues_count,
      topics: r.topics ?? [], created_at: r.created_at, updated_at: r.updated_at,
      pushed_at: r.pushed_at, owner_avatar_url: r.owner?.avatar_url ?? null,
      owner_type: r.owner?.type ?? null, readme: null, readme_html_url: null,
      fetched_at: null,
    } satisfies RepoDTO;
  });

  return { items, total: data.total_count, page, per_page: perPage };
}

/** Distinct languages with repo counts, for filter UIs. */
export async function topLanguages(limit = 30): Promise<{ language: string; count: number }[]> {
  return query(
    `select language, count(*)::int as count from gitscroll.repo_cache
     where language is not null group by language order by count desc limit $1`,
    [limit],
  );
}

export async function getCachedRepoDTO(key: string): Promise<RepoDTO | null> {
  const row = await queryOne<CacheRow>('select * from gitscroll.repo_cache where repo_key = $1', [key]);
  return row ? rowToDTO(row) : null;
}

/** Batch variant — one query for many keys (Workers subrequest-friendly). */
export async function getCachedRepoDTOs(keys: string[]): Promise<Map<string, RepoDTO>> {
  if (!keys.length) return new Map();
  const rows = await query<CacheRow>('select * from gitscroll.repo_cache where repo_key = any($1)', [keys]);
  return new Map(rows.map((r) => [r.repo_key, rowToDTO(r)]));
}
