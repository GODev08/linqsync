# Project invite emails

Sending an invite from the app **always saves a row** in `invites`.  
**Email is separate** — it only sends if Resend is configured on Supabase.

## Why no email arrived

1. **No email integration was wired** — only database insert (now fixed with `send-project-invite`).
2. **`RESEND_API_KEY` not set** in Supabase Edge Function secrets.
3. **Function not deployed** — `send-project-invite` must be deployed like other functions.
4. **Resend sandbox** — test emails only go to your Resend account email until domain is verified.
5. **Spam folder** — check junk for `notifications@linqsync.com` or `onboarding@resend.dev`.

## Setup
1-611-1330.
```bash
cd linqsync-app
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF

npx supabase secrets set \
  RESEND_API_KEY=re_... \
  APP_URL=http://localhost:5173 \
  INVITE_FROM_EMAIL=onboarding@resend.dev

npx supabase functions deploy send-project-invite
```

For production, verify your domain in Resend and set:

`INVITE_FROM_EMAIL=notifications@yourdomain.com`

## What the invitee receives

- Subject: `{Your name} invited you to "{Project title}" on LinqSync`
- Link to view the brief (`/brief/{share_token}`)
- Link to sign up with the same email
