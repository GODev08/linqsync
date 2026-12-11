# LinqSync — Frontend Application

The professional network built for the construction and real estate industry.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18 + TypeScript + Vite |
| Styling | Tailwind CSS v3 |
| Routing | React Router v6 |
| State | Zustand |
| Data Fetching | Supabase JS + custom hooks |
| Backend / DB | Supabase (PostgreSQL 15) |
| Auth | Supabase Auth (email/password + magic link) |
| Storage | Supabase Storage |
| Payments | Stripe (Subscriptions + Connect) |
| Email | Resend (via Edge Functions) |
| Deployment | Vercel (frontend) + Supabase (backend) |

---

## Project Structure

```
src/
├── components/
│   ├── auth/           # ProtectedRoute guard
│   ├── layout/         # AppLayout, Sidebar, NotificationBell
│   └── ui/             # Avatar, Modal, EmptyState, Spinner, Select
├── hooks/
│   ├── useAuth.ts      # Supabase auth session listener
│   └── useNotifications.ts  # Realtime notifications hook
├── lib/
│   ├── constants.ts    # USER_ROLES, PROJECT_TYPES, COMMISSION_RATES
│   ├── stripe.ts       # Stripe.js loader
│   ├── supabase.ts     # Supabase client
│   └── utils.ts        # formatCurrency, formatDate, cn(), etc.
├── pages/
│   ├── auth/           # LoginPage, SignupPage (2-step onboarding)
│   ├── public/         # LandingPage, PublicCardPage, ReferralLandingPage
│   ├── BillingPage.tsx
│   ├── CardPage.tsx
│   ├── DashboardPage.tsx
│   ├── DiscoverPage.tsx
│   ├── EarningsPage.tsx
│   ├── MessagesPage.tsx
│   ├── NewProjectPage.tsx
│   ├── ProjectDetailPage.tsx
│   └── ProjectsPage.tsx
├── store/
│   └── authStore.ts    # Zustand store: user, membership tier
├── types/
│   └── database.ts     # All TypeScript interfaces matching DB schema
├── App.tsx             # All routes wired up
└── index.css           # Tailwind + custom design system
supabase/
└── functions/
    ├── activate-tier-2/           # $250 one-time Tier 2 checkout
    ├── stripe-webhook/            # Tier 2 payment + Connect transfer events
    └── create-connect-onboarding/ # Stripe Connect for commission payouts
```

---

## Setup

### 1. Clone & Install

```bash
cd linqsync-app
npm install
```

### 2. Environment Variables

```bash
cp .env.example .env
```

Fill in `.env` with your values:

```env
VITE_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
VITE_STRIPE_PUBLISHABLE_KEY=pk_live_...
VITE_APP_URL=https://linqsync.com
```

### 3. Database (Supabase)

Run the SQL files in order in the Supabase SQL Editor (full steps: [`../SUPABASE_DEPLOY.md`](../SUPABASE_DEPLOY.md)):
```
01_schema.sql → 02_rls.sql → 03_referral_payout.sql → 05_chunks_and_guest_responses.sql
→ 07_post_commissions.sql → 07_auth_onboarding.sql → 08_complete_profile_rpc.sql
→ sql/two_tier_free_model.sql
```
(`04` and `06` are Edge Function TypeScript — not run in SQL Editor.)

Enable Realtime on: `messages`, `notifications`, `invites`, `bids`

Enable `pg_cron` extension for monthly payout scheduling.

Create Storage bucket: `project-attachments` (private)

### 4. Edge Functions (Supabase)

```bash
# Install Supabase CLI
npm install -g supabase

# Login
supabase login

# Link to your project
supabase link --project-ref <your-project-ref>

# Set secrets
supabase secrets set \
  STRIPE_SECRET_KEY=sk_live_... \
  STRIPE_WEBHOOK_SECRET=whsec_... \
  SUPABASE_SERVICE_ROLE_KEY=eyJ... \
  RESEND_API_KEY=re_... \
  APP_URL=https://linqsync.com \
  TIER_2_PRICE_CENTS=25000 \
  IP_SALT=<random-32-char-string>

# Deploy edge functions
supabase functions deploy activate-tier-2
supabase functions deploy stripe-webhook
supabase functions deploy create-connect-onboarding
supabase functions deploy charge-commission-claim
```

### 5. Stripe Configuration

1. **Tier 2** — one-time `$250` charge is created dynamically by `activate-tier-2` (no recurring price IDs needed).
2. Enable **Stripe Connect** for commission payouts to members.
3. Add webhook endpoint: `https://<your-project>.supabase.co/functions/v1/stripe-webhook`
4. Select events:
   - `checkout.session.completed`
   - `transfer.paid` / `transfer.failed`

### 6. Run Locally

```bash
npm run dev
```

### 7. Deploy to Vercel

```bash
# Connect repo to Vercel, or:
npx vercel --prod
```

Set the same environment variables in Vercel Dashboard > Project Settings > Environment Variables.

---

## Key Routes

| Route | Description | Auth |
|-------|-------------|------|
| `/` | Marketing landing page | Public |
| `/join?ref=<code>` | Referral landing page | Public |
| `/card/<token>` | Public professional card | Public |
| `/login` | Sign in (password + magic link) | Public |
| `/signup` | 2-step onboarding with referral capture | Public |
| `/dashboard` | Overview + stats | Protected |
| `/card` | Edit professional card + analytics | Protected |
| `/projects` | Project list + management | Protected |
| `/projects/new` | Post new project | Protected |
| `/projects/:id` | Project detail + bids + invites | Protected |
| `/discover` | Search/filter professional directory | Protected |
| `/messages` | Real-time DMs | Protected |
| `/earnings` | Referral tree + payout history | Protected |
| `/billing` | Tier 1 / Tier 2 membership + Activate Commission Access | Protected |

---

## Payout Structure

| Level | Rate | Per member/month |
|-------|------|-----------------|
| 1 | 20% | $2.00 |
| 2 | 10% | $1.00 |
| 3 | 5% | $0.50 |
| 4 | 2.5% | $0.25 |
| 5 | 1% | $0.10 |

Payouts are processed on the 1st of each month via Stripe Connect.

---

## Membership tiers

- **Tier 1 (free)** — join, post briefs, share card, invite, discover, message
- **Tier 2 ($250/year)** — commission economy: attach commissions, promote projects, earn payouts
- Tier 2 is activated via Stripe Checkout; webhook upgrades `users.membership_tier`
- Commission writes are gated server-side via `is_tier_2_member()` RLS
