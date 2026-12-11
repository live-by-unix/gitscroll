# Gitscroll

**Doomscroll GitHub.**

Gitscroll is a social discovery platform that makes finding GitHub repositories feel like scrolling a short-form video feed. Swipe (or scroll) through real repositories, react to them, join discussions, save the good ones, and get a feed that gets better the more you use it.

> *Have you ever been bored but wanted to find coding insights and ideas from GitHub?*
> Well, me neither. But here it is.

- Infinite vertical repository feed with rich cards and README previews
- Reddit-style discussions with threaded replies and comment reactions
- Likes, dislikes, saves, and sharing — synced to your account
- Adaptive recommendation engine that learns from your behavior
- Search and explore by language, topic, popularity, and freshness
- Works on desktop and mobile, dark-first design

Idea by **live-by-unix**. Code by **live-by-unix** and **live-by-linux**.

---

## Quick start

```bash
npm install
npm run dev
```

Then open **http://localhost:5173**. The Vite dev server proxies `/api` to the Express backend on `http://localhost:8787`.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Runs frontend (Vite) + backend (tsx watch) together |
| `npm run dev:web` | Frontend only |
| `npm run dev:api` | Backend only |
| `npm run build` | Production frontend build to `dist/` |
| `npm run typecheck` | TypeScript checks for client and server |
| `npm test` | Vitest unit tests |
| `npm run migrate` | Apply pending SQL migrations to Neon |
| `npm run preview` | Preview the production build |
| `npm run pages:dev` | Build + serve the Cloudflare Pages version locally (wrangler, port 8788) |
| `npm run pages:deploy` | Build + deploy to Cloudflare Pages via wrangler |

## Cloudflare Pages deployment

The app also runs as a static site on **Cloudflare Pages**: the Vite build output (`dist/`) is served as static assets and the whole `/api/*` surface is implemented as a [Pages Function](https://developers.cloudflare.com/pages/functions/) (`functions/api/[[path]].ts`, Hono) that talks to Neon Postgres via the `@neondatabase/serverless` HTTP driver and verifies Neon Auth JWTs with `jose` — same code paths as the Express backend (`functions/lib/` mirrors `server/`).

To deploy:

1. Connect the repo in the Cloudflare dashboard (Pages → Create → Connect to Git), or run `npm run pages:deploy`.
2. Build settings: **build command** `npm run build`, **output directory** `dist`.
3. Add environment variables (Settings → Variables and Secrets): `CONNECTION_URL_NEON`, `NEON_AUTH_URL`, `NEON_JWKS_URL`, `GITHUB_SCROLL_KEY`, and `VITE_NEON_AUTH_URL` (baked into the frontend build).
4. For local function dev: copy `.env` values into `.dev.vars` (gitignored) and run `npm run pages:dev` → http://localhost:8788.

Notes:

- `functions/lib/social.ts` implements `setReaction` as a single atomic CTE statement because the Neon HTTP driver has no interactive transactions (the Express version uses `pool.connect()`).
- Rate limiting is per-isolate best-effort in the Worker (vs per-process in Express).
- The Express backend (`npm run dev`) remains the local development path; Pages Functions are for deployed/static hosting.

## Configuration

Copy `.env.example` to `.env` and fill in the values (never commit `.env`):

| Variable | Required | Description |
|---|---|---|
| `CONNECTION_URL_NEON` | yes | Neon Postgres connection string |
| `NEON_AUTH_URL` | yes | Managed Better Auth base URL (Neon console → Auth) |
| `NEON_JWKS_URL` | yes | JWKS endpoint for verifying auth JWTs |
| `VITE_NEON_AUTH_URL` | yes | Same as `NEON_AUTH_URL`, exposed to the browser |
| `GITHUB_SCROLL_KEY` | yes | GitHub personal access token (server-side only) |
| `NEON_PROJECT_ID` / `NEON_BRANCH_ID` | no | Neon project identifiers |
| `PORT` | no | API port, default `8787` |

Migrations in `migrations/` run automatically when the API starts, or manually via `npm run migrate`. They are plain SQL applied inside transactions and tracked in `gitscroll.migrations`.

## Architecture

```
┌─────────────┐   /api proxy    ┌──────────────────┐   SQL    ┌─────────────────┐
│  React SPA  │ ──────────────► │  Express API     │ ───────► │  Neon Postgres  │
│  (Vite+TS)  │                 │  (server/, tsx)  │          │  schema gitscroll│
└──────┬──────┘                 └────────┬─────────┘          └────────┬────────┘
       │                                 │                           │
       │ Bearer JWT (EdDSA, JWKS)        │ GitHub REST API            │ neon_auth.*
       ▼                                 ▼                           ▼
┌─────────────┐                 ┌──────────────────┐          ┌─────────────────┐
│ Neon Auth   │                 │  GitHub          │          │ Managed Better  │
│ (better-    │                 │  (search, repos, │          │ Auth user       │
│  auth)      │                 │   readmes)       │          │ tables          │
└─────────────┘                 └──────────────────┘          └─────────────────┘
```

- **Frontend** — React 18 + TypeScript + Vite, React Router, `lucide-react` icons, `react-markdown` + `remark-gfm` for safe README rendering (no raw HTML injection).
- **Backend** — Express + TypeScript. JWT auth middleware verifies Neon Auth tokens against the JWKS endpoint (`jose`, EdDSA). All SQL is parameterized.
- **Database** — Neon Postgres. App tables live in the `gitscroll` schema; auth tables are managed by Neon Auth in `neon_auth`.
- **GitHub** — server-side REST client with in-memory TTL caching, persistent repo cache (`gitscroll.repo_cache`, 6h TTL), rate-limit detection, and README caching.

### Database tables (`gitscroll` schema)

| Table | Purpose |
|---|---|
| `profiles` | Username, display name, bio, avatar, settings, public-saved flag |
| `repo_cache` | Cached GitHub repo metadata + README + expiry |
| `reactions` | One like/dislike per user per repo (`PK(user_id, repo_key)`) |
| `saves` | Saved repos (`PK(user_id, repo_key)`) |
| `comments` | Threaded comments (self-referencing `parent_id`, depth ≤ 3) |
| `comment_reactions` | Like/dislike on comments |
| `interactions` | Behavioral signals: view, readme, open_github, skip, comment |
| `served` | Repos already shown in a user's For You feed (dedupe) |
| `migrations` | Applied migration tracking |

### API overview

Public: `GET /api/health`, `GET /api/feed/for-you|trending|explore`, `GET /api/repos/search`, `GET /api/repos/:owner/:name`, `GET /api/repos/:owner/:name/comments|counts`, `GET /api/users/:username`, `GET /api/meta/languages`.

Authenticated (`Authorization: Bearer <jwt>`): `GET /api/me`, `PATCH /api/me/profile`, `PUT /api/repos/:o/:n/reaction|save`, `GET /api/me/saved`, `POST /api/repos/:o/:n/comments`, `PATCH|DELETE /api/comments/:id`, `PUT /api/comments/:id/reaction`, `POST /api/interactions`.

### Recommendation engine

`server/recommend.ts` implements a transparent weighted scoring algorithm (not ML):

1. **User vector** — interactions are aggregated into per-language and per-topic weights using the signal table below.
2. **Candidate pool** — the For You feed queries GitHub search across the user's top languages/topics (or defaults for cold start) plus freshness/popularity queries.
3. **Scoring** — `score = interest_similarity + popularity(log stars) + freshness(pushed <30d) + exploration_noise − negative_penalty`.
4. **Ranking** — sorted by score with light diversity reranking; repos the user disliked or repeatedly skipped are suppressed; already-served repos are excluded per feed session.

| Interaction | Weight |
|---|---:|
| Like | +5 |
| Dislike | −8 |
| Save | +8 |
| Open on GitHub | +5 |
| Read README (≥5s) | +3 |
| Meaningful view (≥4s dwell) | +2 |
| Comment | +3 |
| Rapid skip (<1.5s) | −1 |

Views under 4 seconds and skips are recorded as negative/neutral signals respectively; duplicate counting is avoided because reactions, saves, and comments are read from their own tables while `interactions` only stores passive behavioral events.

### Authentication

Managed Better Auth (Neon Auth). The SPA uses `@neon/auth` with the Better Auth React adapter; sign-in/up supports email+password and Google/GitHub OAuth. The API never sees passwords — it verifies short-lived EdDSA JWTs (15 min) against the Neon JWKS endpoint and maps `sub` to `neon_auth.user.id`. Sessions use secure HttpOnly cookies on the auth domain; the SPA forwards the JWT as a Bearer token.

### LocalStorage

Only non-sensitive UI state: theme, reduced motion, feed density, preferred languages/topics (also synced to `profiles.settings`), and an anonymous feed-dedupe ID. No tokens or credentials are stored client-side beyond the auth provider's own session cookie.

## Security notes

- GitHub token and DB URL are server-only env vars; never shipped to the browser.
- Parameterized SQL everywhere; FK constraints and unique constraints prevent duplicate reactions/saves.
- Server-side authorization on every mutating endpoint; comment edit/delete restricted to the author.
- Markdown rendered via `react-markdown` (raw HTML disabled); external links get `rel="noopener noreferrer nofollow"`.
- Rate limiting (per-IP), security headers, CORS restricted to localhost origins in dev.
- Input validation on usernames, comment length, interaction types, and repo keys.

## Testing

`npm test` runs Vitest unit tests covering the recommendation scorer, settings storage, and username validation. Typecheck both projects with `npm run typecheck`.

## License

BSD 3-Clause — see [LICENSE](LICENSE). © live-by-unix.
# GitScroll
## **Doomscrolling, but on github repos.**


### Have you ever found yourself bored, but want to find coding insights and ideas from Github?

Well, me neither.

### But here it is!!!

**GitScroll** is an application to **doomscroll**, but on ***Github.***
You can scroll through **Repositories**, **pull requests**, and **issues** !

You can use **GitScroll** when you are ***bored out of your mind*** at **school** or **work** and *mask* it as learning coding!

**Log in** with **Google** *or* **Github** to leave **likes** and **comments** that other **gitscroll** users can see!

### Happy scrolling!

Idea by **live-by-linux**

Code by **live-by-linux** and **live-by-unix**


