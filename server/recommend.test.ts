import { describe, it, expect } from 'vitest';
import { scoreRepo, rankRepos, SIGNAL_WEIGHTS, type UserVector } from './recommend.js';
import type { RepoDTO } from './github.js';

function makeRepo(overrides: Partial<RepoDTO>): RepoDTO {
  return {
    repo_key: 'owner/repo', owner: 'owner', name: 'repo', full_name: 'owner/repo',
    description: null, html_url: 'https://github.com/owner/repo', homepage: null,
    language: 'Python', language_color: null,
    stars: 100, forks: 10, open_issues: 2,
    topics: ['cli'], created_at: null, updated_at: null,
    pushed_at: new Date().toISOString(),
    owner_avatar_url: null, owner_type: null,
    readme: null, readme_html_url: null, fetched_at: null,
    ...overrides,
  };
}

function makeVec(): UserVector {
  return {
    langs: new Map([['python', 20], ['rust', -8]]),
    topics: new Map([['cli', 15], ['machine-learning', -5]]),
    negative: new Set(['owner/bad']),
    seen: new Set(['owner/good']),
    totalInteractions: 5,
  };
}

describe('scoreRepo', () => {
  it('prefers repos matching liked languages and topics', () => {
    const vec = makeVec();
    const liked = scoreRepo(makeRepo({ repo_key: 'a/b', language: 'Python', topics: ['cli', 'devops'] }), vec);
    const dislikedLang = scoreRepo(makeRepo({ repo_key: 'c/d', language: 'Rust', topics: ['cli'] }), vec);
    expect(liked.score).toBeGreaterThan(dislikedLang.score);
    expect(liked.reasons.length).toBeGreaterThan(0);
  });

  it('suppresses negatively-interacted repos', () => {
    const vec = makeVec();
    const bad = scoreRepo(makeRepo({ repo_key: 'owner/bad', language: 'Python', topics: ['cli'], stars: 50000 }), vec);
    const ok = scoreRepo(makeRepo({ repo_key: 'owner/good', language: 'Python', topics: ['cli'], stars: 100 }), vec);
    expect(bad.score).toBeLessThan(ok.score);
  });

  it('rewards popularity and freshness', () => {
    const vec: UserVector = { langs: new Map(), topics: new Map(), negative: new Set(), seen: new Set(), totalInteractions: 0 };
    const popular = scoreRepo(makeRepo({ repo_key: 'p/1', stars: 100000 }), vec);
    const obscure = scoreRepo(makeRepo({ repo_key: 'p/2', stars: 5 }), vec);
    expect(popular.score).toBeGreaterThan(obscure.score);
  });

  it('works without a user vector (cold start)', () => {
    const a = scoreRepo(makeRepo({ repo_key: 'x/1', stars: 1000 }), null);
    const b = scoreRepo(makeRepo({ repo_key: 'x/2', stars: 10 }), null);
    expect(a.score).toBeGreaterThan(b.score);
    expect(a.reasons).toEqual([]);
  });
});

describe('rankRepos', () => {
  it('orders by score descending and respects limit', () => {
    const vec = makeVec();
    const repos = [
      makeRepo({ repo_key: 'r/1', language: 'Rust', stars: 50000 }),
      makeRepo({ repo_key: 'r/2', language: 'Python', topics: ['cli'], stars: 500 }),
      makeRepo({ repo_key: 'r/3', language: 'Python', topics: ['cli'], stars: 400 }),
    ];
    const ranked = rankRepos(repos, vec, { limit: 2 });
    expect(ranked).toHaveLength(2);
    expect(ranked[0].score).toBeGreaterThanOrEqual(ranked[1].score);
  });
});

describe('SIGNAL_WEIGHTS', () => {
  it('matches the documented initial weighting', () => {
    expect(SIGNAL_WEIGHTS.like).toBe(5);
    expect(SIGNAL_WEIGHTS.dislike).toBe(-8);
    expect(SIGNAL_WEIGHTS.save).toBe(8);
    expect(SIGNAL_WEIGHTS.open_github).toBe(5);
    expect(SIGNAL_WEIGHTS.readme).toBe(3);
    expect(SIGNAL_WEIGHTS.view).toBe(2);
    expect(SIGNAL_WEIGHTS.comment).toBe(3);
    expect(SIGNAL_WEIGHTS.skip).toBe(-1);
  });
});
