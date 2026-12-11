# LinqSync — Backend Implementation Guide

## File Order

| File | Purpose | Run in |
|------|---------|--------|
| `01_schema.sql` | All tables, indexes, triggers | Supabase SQL editor |
| `02_rls.sql` | Row Level Security policies + helper functions | Supabase SQL editor |
| `03_referral_payout.sql` | Referral tree, earnings, payout engine | Supabase SQL editor |
| `04_stripe_webhook.ts` | Stripe event handler + payout executor | Supabase Edge Function |

---

## Setup Checklist

### 1. Supabase Project
- Create a new project at supabase.com
- Run SQL files 01 → 02 → 03 in the SQL editor in order
- Enable **Realtime** on: `messages`, `notifications`, `invites`, `bids`
- Enable **pg_cron** extension (for monthly payout scheduling)
- Enable **Storage** and create a bucket: `project-attachments` (private)

### 2. Stripe
- Create a Stripe account at stripe.com
- Create a **Product**: "LinqSync Professional"
- Create a **Price**: $10.00 / month recurring → note the `price_id`
- Enable **Stripe Connect** (Standard or Express accounts for earner payouts)
- Add webhook endpoint: `https://<your-project>.supabase.co/functions/v1/stripe-webhook`
- Select events:
  - `customer.subscription.created`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`
  - `invoice.payment_succeeded`
  - `invoice.payment_failed`
  - `transfer.paid`
  - `transfer.failed`

### 3. Deploy Edge Function
```bash
supabase functions new stripe-webhook
# Copy 04_stripe_webhook.ts into supabase/functions/stripe-webhook/index.ts

supabase secrets set \
  STRIPE_SECRET_KEY=sk_live_... \
  STRIPE_WEBHOOK_SECRET=whsec_... \
  SUPABASE_URL=https://xxx.supabase.co \
  SUPABASE_SERVICE_ROLE_KEY=...

supabase functions deploy stripe-webhook
```

### 4. Add stripe_connect_account_id column
After Step 1, run:
```sql
ALTER TABLE users ADD COLUMN stripe_connect_account_id TEXT;
```
This is populated when a user onboards to Stripe Connect to receive payouts.

### 5. Schedule Monthly Payouts
Uncomment the `cron.schedule` block at the bottom of `03_referral_payout.sql`
after enabling the pg_cron extension.

---

## Multi-Level Payout Structure

### How it works

```
User A refers → User B  (Level 1 to A: 20% = $2.00/mo)
User B refers → User C  (Level 2 to A: 10% = $1.00/mo | Level 1 to B: 20% = $2.00/mo)
User C refers → User D  (Level 3 to A: $0.50 | Level 2 to B: $1.00 | Level 1 to C: $2.00)
```

Every time a subscriber's $10 payment clears, the system:
1. Looks up their `referred_by` user (Level 1 upline)
2. Looks up that user's `referred_by` (Level 2 upline)
3. Continues up to 5 levels
4. Creates a `referral_earnings` row for each upline with an active subscription
5. Earnings accumulate until the monthly batch runs

### Commission Rates (adjustable by admin)

| Level | Rate | Per active member/mo |
|-------|------|---------------------|
| 1 | 20% | $2.00 |
| 2 | 10% | $1.00 |
| 3 | 5% | $0.50 |
| 4 | 2.5% | $0.25 |
| 5 | 1% | $0.10 |

**Admins can change rates** without a code deploy:
```sql
SELECT admin_set_commission_rate(1, 25.00, '<admin_user_id>');
-- Total across all levels is capped at 50% — enforced in the function.
```

### Payout Flow

```
invoice.payment_succeeded
  → process_referral_earnings()     creates referral_earnings rows (status: pending)
  
1st of month (pg_cron)
  → run_monthly_payout_batch()      groups pending earnings into referral_payouts (status: approved)

Admin trigger / cron
  → executeApprovedPayouts()        fires Stripe Connect transfers (status: paid)
  
transfer.paid webhook
  → marks referral_payouts + referral_earnings as paid
  → sends in-app notification to earner
```

### Transparency — what members can see

Every member can query their own earnings and downline:

```sql
-- My earnings by level
SELECT * FROM referral_dashboard WHERE earner_id = my_user_id();

-- My downline (who I recruited and their recruits)
SELECT * FROM referral_tree WHERE earner_id = my_user_id();

-- My downline active subscriber count + lifetime earnings per level
SELECT * FROM downline_summary WHERE earner_id = my_user_id();

-- Commission rates (visible to all authenticated users)
SELECT * FROM referral_commission_rates ORDER BY level;
```

### Referral Link

Each user gets a unique referral code stored in `users.referral_code`.
Share link: `https://linqsync.com/join?ref=<referral_code>`

On signup, record `referred_by`:
```sql
UPDATE users SET referred_by = (
  SELECT id FROM users WHERE referral_code = '<ref_param>'
) WHERE id = <new_user_id>;
```

---

## Subscription Gate — How It Works

The `is_active_subscriber()` function (in `02_rls.sql`) is used in every
INSERT/UPDATE policy for projects, invites, bids, and messages.

If a user's subscription lapses, they can still **read** (view their projects,
messages, connections) but cannot **write** (post projects, send invites, bid).
This preserves their data while prompting them to resubscribe.

---

## Environment Variables

```env
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_ID=price_...
SUPABASE_URL=https://xxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...
RESEND_API_KEY=re_...
```

---

## Guest Brief System (added in v2)

### New files

| File | Purpose |
|------|---------|
| `05_chunks_and_guest_responses.sql` | Project chunks, brief views, guest responses, analytics view |
| `06_guest_brief_edge_functions.ts` | Edge functions for serving and receiving guest brief data |

### Run order (updated)
01 → 02 → 03 → 05 (04 and 06 are deployed as Edge Functions, not SQL)

### How the guest brief flow works

```
Member creates project
  → 6 default chunks auto-seeded (overview, budget, timeline, docs, roles, how-to-respond)
  → share_token auto-generated → linqsync.com/p/<token>

Member fills in chunks, marks complete
  → brief_is_ready() returns true when overview + roles + how_to_respond are complete

Member shares link (copy, email, SMS, WhatsApp — anyone)
  → GET /handle-brief-view?token=<token>
  → Returns project + visible complete chunks + owner card
  → Logs row in project_brief_views
  → Dashboard shows "X people viewed your brief today"

Guest reads the brief, fills in response form
  → POST /handle-brief-response
  → Validates share_token, rate-limits by IP (3/hr)
  → Checks if email is existing member → links responder_id if so
  → Inserts guest_responses row
  → Triggers notify_owner_of_response() → notifications table
  → Sends Resend email to project owner
  → Returns join_url with email pre-filled → conversion tracking

Guest joins LinqSync from the nudge
  → mark_guest_converted() links their signup to the project + response
  → Referral commission credited to the project owner's referral tree
```

### New Stripe prices to create

| Price | Amount | Interval | Use for |
|-------|--------|----------|---------|
| price_monthly | $10.00 | month | Monthly subscribers |
| price_annual | $96.00 | year | Annual subscribers (= $8/mo, save $24) |

Both go on the same Stripe Product. The webhook auto-detects interval via
`sub.items.data[0]?.price.recurring?.interval` and sets `billing_interval`
on the subscriptions table accordingly.

### Annual member perks (enforce in RLS / API)
- Priority support flag: `billing_interval = 'annual'`
- Verified badge eligibility: `billing_interval = 'annual'`
- Rate lock: annual price never changes mid-term (Stripe handles this)
- Advanced analytics: full `brief_analytics` view access vs. 30-day window for monthly

### New environment variable needed
```env
IP_SALT=<random-32-char-string>   # used to hash IPs for privacy in brief views
```
