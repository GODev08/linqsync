# Invite and publish emails (Resend)

Sending an invite always saves a row in `invites`, and publishing always saves the project. **Email is optional.** It's sent only when Resend is configured; otherwise the functions return `emailSent: false` with the reason, and the action still succeeds.

| Email | Function | Sender secret |
|---|---|---|
| Project invite | `send-project-invite` | `INVITE_FROM_EMAIL` |
| Publish confirmation | `send-project-published` | `PUBLISH_FROM_EMAIL` |
| New guest response (to the owner) | `handle-brief-response` | `INVITE_FROM_EMAIL` |

## Setup

1. Create a Resend account and **verify your sending domain**. Until then, Resend only delivers to your own account address.
2. Set the Supabase secrets (from a file outside the repo):
   ```bash
   npx supabase secrets set --project-ref <ref> --env-file /path/outside/repo/email.env
   ```
   with
   ```env
   RESEND_API_KEY=re_...
   INVITE_FROM_EMAIL=notifications@your-verified-domain.com
   PUBLISH_FROM_EMAIL=notifications@your-verified-domain.com
   ```
   Consumer addresses (`@gmail.com` etc.) are rejected as senders, and the functions fall back to `onboarding@resend.dev`.
3. `APP_URL` must be the public site URL; links in the emails use it.

All names, titles and messages are HTML-escaped before they go into an email ([docs/SECURITY_AUDIT.md](../docs/SECURITY_AUDIT.md)).

## What the invitee receives

- Subject: `{Sender} invited you to "{Project title}" on LinqSync`
- A link to the brief (`/brief/{share_token}`)
- A link to sign up with the same email, so the invite is linked to the new account

## No email arrived?

1. `RESEND_API_KEY` is not set, or the function response says `emailSent: false`.
2. The domain isn't verified in Resend, so only your Resend account address receives mail.
3. Check the spam folder.
