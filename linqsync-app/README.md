# LinqSync — frontend

React SPA for LinqSync. Project overview, architecture and feature status are in the [root README](../README.md).

## Stack

React 19 · TypeScript · Vite · Tailwind CSS 3 · React Router 7 · Zustand · Supabase JS · hosted on Vercel.

## Run locally

```bash
cp .env.example .env    # see below
npm install
npm run dev             # http://localhost:5173
```

`.env` (the same names are used on Vercel; see [VERCEL_DEPLOY.md](../VERCEL_DEPLOY.md)):

| Variable | Required | Value |
|---|---|---|
| `VITE_SUPABASE_URL` | yes | `https://<ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | yes | `sb_publishable_…` (or legacy `VITE_SUPABASE_ANON_KEY`) |
| `VITE_APP_URL` | yes in production | Public site URL, used in share links |
| `VITE_STRIPE_PUBLISHABLE_KEY` | no | Not used by the current checkout flow |
| `VITE_DEV_SKIP_TIER_2` | no | Local dev only: bypasses the Tier 2 gate in the commission builder. Never set in production |

Only `VITE_*` values reach the browser. Never put secret keys in them.

The backend (database, auth, edge functions) must be set up first: [SUPABASE_DEPLOY.md](../SUPABASE_DEPLOY.md).

## Scripts

| Command | |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Type-check (`tsc -b`) and production build to `dist/` |
| `npm run lint` | ESLint. It must pass with 0 errors (CI); warnings are React Compiler readiness hints |
| `npx tsc -p supabase/functions/tsconfig.json` | Type-check the edge functions |
| `deno test --allow-env supabase/functions/tests/` | Edge-function unit tests |

## Layout

```
src/
  App.tsx            routes
  pages/             one file per screen (auth/, public/ for signed-out pages)
  components/        UI by feature (brief, invites, messaging, post-wizard, …)
  hooks/             data hooks (auth, conversations, notifications, …)
  lib/               Supabase client, API helpers, formatting
  store/authStore.ts signed-in user and profile (Zustand)
  types/database.ts  table types
supabase/
  functions/         Deno edge functions (deployed with the Supabase CLI, not Vercel)
  config.toml        per-function JWT settings
```

Data access goes straight to Supabase with the user's session, and row-level security decides what each user can read or write. Anything that needs the service role, Stripe or email goes through an edge function. Signed-out pages read only the `public_profiles` view and the `handle-brief-view` function.

## Routes

| Route | Page | Access |
|---|---|---|
| `/` | Landing | Public |
| `/pricing` | Tier 1 / Tier 2 | Public |
| `/join?ref=<code>` | Referral landing | Public |
| `/card/:token` | Public professional card | Public |
| `/brief/:token`, `/p/:token` | Shared project brief (guests can respond) | Public |
| `/login`, `/signup` | Password or magic link; signup keeps the referral code | Public |
| `/dashboard` | Overview | Member |
| `/card` | Edit professional card | Member |
| `/projects`, `/projects/new`, `/projects/:id` | Briefs, post wizard, collaboration room | Member |
| `/discover` | Directory and commissions | Member |
| `/messages`, `/invites`, `/bids` | Messaging, invites, bids | Member |
| `/earnings` | Referral earnings | Member |
| `/billing` | Membership, Tier 2 checkout, card on file | Member |
| `/portfolio` | Coming soon | Member |
