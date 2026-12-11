-- Gitscroll initial schema. Auth tables live in neon_auth schema (Managed Better Auth).
create schema if not exists gitscroll;

create table if not exists gitscroll.profiles (
  user_id uuid primary key references neon_auth."user"(id) on delete cascade,
  username text not null unique,
  display_name text,
  bio text,
  avatar_url text,
  settings jsonb not null default '{}'::jsonb,
  show_saved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists gitscroll.repo_cache (
  repo_key text primary key,
  owner text not null,
  name text not null,
  full_name text not null,
  description text,
  html_url text,
  homepage text,
  language text,
  language_color text,
  stargazers_count integer not null default 0,
  forks_count integer not null default 0,
  open_issues_count integer not null default 0,
  watchers_count integer not null default 0,
  topics jsonb not null default '[]'::jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  pushed_at timestamptz,
  owner_avatar_url text,
  owner_type text,
  readme text,
  readme_html_url text,
  readme_fetched_at timestamptz,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '6 hours'
);
create index if not exists repo_cache_language_idx on gitscroll.repo_cache(language);
create index if not exists repo_cache_stars_idx on gitscroll.repo_cache(stargazers_count desc);
create index if not exists repo_cache_updated_idx on gitscroll.repo_cache(updated_at desc nulls last);

create table if not exists gitscroll.reactions (
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  repo_key text not null,
  type text not null check (type in ('like','dislike')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, repo_key)
);
create index if not exists reactions_repo_idx on gitscroll.reactions(repo_key);

create table if not exists gitscroll.saves (
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  repo_key text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, repo_key)
);
create index if not exists saves_user_idx on gitscroll.saves(user_id, created_at desc);

create table if not exists gitscroll.comments (
  id uuid primary key default gen_random_uuid(),
  repo_key text not null,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  parent_id uuid references gitscroll.comments(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists comments_repo_idx on gitscroll.comments(repo_key, created_at);
create index if not exists comments_parent_idx on gitscroll.comments(parent_id);

create table if not exists gitscroll.comment_reactions (
  comment_id uuid not null references gitscroll.comments(id) on delete cascade,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  type text not null check (type in ('like','dislike')),
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create table if not exists gitscroll.interactions (
  id bigserial primary key,
  user_id uuid not null references neon_auth."user"(id) on delete cascade,
  repo_key text not null,
  type text not null check (type in ('view','readme','open_github','skip','comment')),
  dwell_ms integer,
  created_at timestamptz not null default now()
);
create index if not exists interactions_user_repo_idx on gitscroll.interactions(user_id, repo_key);
create index if not exists interactions_user_type_idx on gitscroll.interactions(user_id, type, created_at);

create table if not exists gitscroll.served (
  actor text not null,
  repo_key text not null,
  feed text not null default 'for_you',
  served_at timestamptz not null default now(),
  primary key (actor, repo_key, feed)
);
create index if not exists served_actor_idx on gitscroll.served(actor, feed);

create table if not exists gitscroll.migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);
