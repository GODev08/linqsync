# Dev-only SQL scripts — never run against production

These scripts bypass or loosen security rules for local testing. Running any of them on a live database weakens access control or alters real users' data.

| Script | What it does |
|--------|--------------|
| `dev_skip_subscription_gate.sql` | Drops the subscription/Tier 2 checks from insert policies (projects, invites, bids, commissions) |
| `dev_enable_publish.sql` | Same idea for publishing projects, invites and commissions |
| `dev_restore_subscription_gate.sql` | Re-adds the subscription gate — but also drops the Tier 2 check on `post_commissions`; review before use |
| `dev_active_subscription.sql` | Inserts a fake active subscription for one user |
| `dev_payment_method.sql` | Marks a user as having a card on file without a real Stripe card |
| `dev_activate_tier_2.sql` | Grants Tier 2 to one user without payment |
| `seed_demo_projects.sql` | For **every** user: replaces seed-titled projects with demo briefs, fake guest responses, bids, and grants Tier 2 |
