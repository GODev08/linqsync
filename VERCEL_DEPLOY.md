# Deploy the LinqSync frontend to Vercel

The React app in **`linqsync-app/`** is a static SPA. Vercel hosts only that. Database, auth and edge functions stay on Supabase ([SUPABASE_DEPLOY.md](SUPABASE_DEPLOY.md)).

Production: **https://linqsync-app.vercel.app**. It's built automatically when `main` is pushed to GitHub.

---

## 1. Import the repo

1. [vercel.com/new](https://vercel.com/new) → import the GitHub repo.
2. **Root Directory:** `linqsync-app`. This is required, because the repo root isn't the app.
3. The framework preset detects **Vite**. Build `npm run build`, output `dist`. `linqsync-app/vercel.json` already sets these, plus the SPA rewrite and security headers.

## 2. Environment variables

Under **Project → Settings → Environment Variables**, add these for **Production** and **Preview**:

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` (Supabase → Project Settings → API Keys). The legacy `VITE_SUPABASE_ANON_KEY` also works |
| `VITE_APP_URL` | `https://linqsync-app.vercel.app` (https, no trailing slash); used in share links |
| `VITE_STRIPE_PUBLISHABLE_KEY` | `pk_test_…` / `pk_live_…`. Optional: the current app redirects to Stripe Checkout and doesn't load Stripe.js |

**The `VITE_` prefix is required.** Vite only puts variables starting with `VITE_` into the browser bundle, and it does so **at build time**. So:

- Variables without the prefix are invisible to the app. That includes the `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `POSTGRES_*` and other variables the **Vercel↔Supabase integration** adds; the app doesn't use them.
- After adding or changing a variable, **redeploy**. Running deployments keep their old values.
- Never put a secret key (`sk_…`, `sb_secret_…`, service role) in a `VITE_` variable. It would be public.

## 3. After the first deploy

- **Supabase → Authentication → URL Configuration:**
  - Site URL: `https://linqsync-app.vercel.app`
  - Redirect URLs: add `https://linqsync-app.vercel.app/**`
- **Supabase edge secrets:** `APP_URL` and `ALLOWED_ORIGINS` must include the same origin ([SUPABASE_DEPLOY.md](SUPABASE_DEPLOY.md#secrets)).
- **Custom domain** (optional): add it under Vercel → Domains, then update `VITE_APP_URL`, the Supabase URLs, `APP_URL` and `ALLOWED_ORIGINS`.

## CLI alternative

```bash
cd linqsync-app
npx vercel link
npx vercel env add VITE_SUPABASE_URL production
npx vercel env add VITE_SUPABASE_PUBLISHABLE_KEY production
npx vercel env add VITE_APP_URL production
npx vercel --prod
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| **Blank page**; the console shows *Missing Supabase environment variables* | The build had no `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY`. Check the names (prefix!) and the environment (Production ticked), then redeploy |
| To check what a deployment was built with | Open the deployed `/assets/index-*.js` and search for `supabase.co`. No match means the variables were missing at build time |
| Build runs from the repo root and fails | Set **Root Directory** to `linqsync-app` |
| Login redirect fails | Add the URL to Supabase Auth Redirect URLs |
| 404 on refresh | `vercel.json` rewrites must be committed |
