# Deploy LinqSync frontend to Vercel

The React app lives in **`linqsync-app/`**. Supabase (database, auth, edge functions) stays on Supabase — only the static SPA is deployed to Vercel.

---

## Option A — Vercel Dashboard (recommended)

### 1. Import the repo

1. Go to [vercel.com/new](https://vercel.com/new).
2. Import your GitHub repo (`linqsync`).
3. **Root Directory:** click **Edit** → set to **`linqsync-app`** (required — repo root is not the app).
4. Framework Preset should auto-detect **Vite**.

| Setting | Value |
|---------|--------|
| Root Directory | `linqsync-app` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Install Command | `npm install` |

### 2. Environment variables

In **Project → Settings → Environment Variables**, add (Production + Preview):

| Name | Example |
|------|---------|
| `VITE_SUPABASE_URL` | `https://xxxx.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | `eyJ...` (anon key, not service role) |
| `VITE_STRIPE_PUBLISHABLE_KEY` | `pk_test_...` or `pk_live_...` |
| `VITE_STRIPE_PRICE_ID_MONTHLY` | `price_...` |
| `VITE_STRIPE_PRICE_ID_ANNUAL` | `price_...` |
| `VITE_APP_URL` | `https://your-project.vercel.app` (your real Vercel URL) |

Copy values from your local `linqsync-app/.env`. Do **not** commit `.env` to git.

### 3. Deploy

Click **Deploy**. After the first deploy, copy the production URL and update:

- **`VITE_APP_URL`** on Vercel to that URL (redeploy after changing).
- **Supabase** → Authentication → URL Configuration:
  - **Site URL:** `https://your-project.vercel.app`
  - **Redirect URLs:** add `https://your-project.vercel.app/**`
- **Supabase Edge secrets:** `APP_URL=https://your-project.vercel.app`
- **Stripe Checkout** (if used): success/cancel URLs already use `VITE_APP_URL` from the app.

### 4. Custom domain (optional)

Vercel → **Domains** → add `linqsync.com` (or your domain), then set `VITE_APP_URL` to that domain and update Supabase/Stripe URLs again.

---

## Option B — Vercel CLI

From the repo:

```powershell
cd linqsync-app
npm install
npx vercel login
npx vercel link
```

Add env vars (once per project):

```powershell
npx vercel env add VITE_SUPABASE_URL
npx vercel env add VITE_SUPABASE_ANON_KEY
npx vercel env add VITE_STRIPE_PUBLISHABLE_KEY
npx vercel env add VITE_STRIPE_PRICE_ID_MONTHLY
npx vercel env add VITE_STRIPE_PRICE_ID_ANNUAL
npx vercel env add VITE_APP_URL
```

Deploy:

```powershell
npx vercel          # preview
npx vercel --prod   # production
```

---

## SPA routing

`linqsync-app/vercel.json` rewrites all non-asset routes to `index.html` so React Router works (`/dashboard`, `/projects/new`, `/p/:token`, etc.).

---

## Troubleshooting

| Issue | Fix |
|-------|-----|
| Build runs from repo root, fails | Set **Root Directory** to `linqsync-app` |
| Blank page / missing env | All `VITE_*` vars must be set on Vercel; redeploy after adding |
| Login redirect fails | Add Vercel URL to Supabase Auth redirect URLs |
| Stripe checkout wrong return URL | Set `VITE_APP_URL` to production URL and redeploy |
| 404 on refresh | Ensure `vercel.json` rewrites are committed |

---

## What is NOT deployed on Vercel

- PostgreSQL / RLS → Supabase  
- Edge Functions → `supabase functions deploy`  
- Stripe webhooks → Supabase function URL  

See `SUPABASE_DEPLOY.md` and `ARCHITECTURE.md` for backend setup.
