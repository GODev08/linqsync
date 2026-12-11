# Guest brief Edge Functions

The reference file `06_guest_brief_edge_functions.ts` in the repo root is **documentation only** — Supabase does not deploy it automatically.

Deployable copies live under:

- `linqsync-app/supabase/functions/handle-brief-view/index.ts` (one file)
- `linqsync-app/supabase/functions/handle-brief-response/index.ts` (one file)

## Dashboard vs CLI

| Where you edit | `_shared` folder? |
|----------------|-------------------|
| **Supabase Dashboard** (web editor) | **No** — one `index.ts` per function only. Paste the full file from the repo. |
| **Local repo + CLI** | Optional; each function is **self-contained** (no import from `_shared` needed). |

If you paste code in the Dashboard that says `import '../_shared/...'`, it will **fail** — use the single `index.ts` from this repo instead.

**Recommended:** deploy from your machine with the CLI (bundles everything correctly).

## Deploy

```powershell
cd linqsync-app
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF

npx supabase functions deploy handle-brief-view --project-ref YOUR_PROJECT_REF
npx supabase functions deploy handle-brief-response --project-ref YOUR_PROJECT_REF
```

## Secrets (Supabase Dashboard → Edge Functions → Secrets)

| Name | Purpose |
|------|---------|
| `SUPABASE_SERVICE_ROLE_KEY` | Auto-injected on deploy |
| `RESEND_API_KEY` | Optional — email owner when someone responds |
| `APP_URL` | Links in emails (`https://linqsync.com` or `http://localhost:5173`) |
| `INVITE_FROM_EMAIL` | Verified domain sender (not `@gmail.com`) |
| `IP_SALT` | Optional — hash IPs for rate limits |

Both functions use **`verify_jwt = false`** (guests have no login).

## App wiring

`PublicBriefPage` submits responses via **`handle-brief-response`** (service role insert + rate limit).

Brief **loading** still uses direct Supabase reads; run `sql/dev_public_brief_read.sql` if guests cannot see the project.

## Verify

Supabase Dashboard → **Edge Functions** → both functions listed with recent deploy time.

Send a test response on `/brief/<share_token>` — toast should say success; row appears in `guest_responses`.
