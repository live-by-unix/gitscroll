export interface Repo {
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
  my_reaction?: 'like' | 'dislike' | null;
  saved?: boolean;
  score?: number;
  reasons?: string[];
}

export interface Profile {
  user_id?: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  settings?: Record<string, unknown>;
  show_saved?: boolean;
  created_at?: string;
}

export interface Comment {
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
  likes: number;
  dislikes: number;
  my_reaction: 'like' | 'dislike' | null;
  replies?: Comment[];
}

export interface SessionUser {
  id: string;
  email?: string;
  name?: string;
}

export interface MeResponse {
  user: SessionUser;
  profile: Profile;
}
