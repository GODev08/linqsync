/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Body = {
  inviteId: string;
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Escape text before putting it inside email HTML. */
function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Single-line text for email subjects. */
function headerText(value: string, max = 150): string {
  return value.replace(/[\r\n]+/g, ' ').slice(0, max);
}

/** Resend only allows From addresses on domains you verify (not @gmail.com, etc.). */
function resolveFromEmail(): string {
  const configured = Deno.env.get('INVITE_FROM_EMAIL')?.trim();
  const fallback = 'onboarding@resend.dev';
  if (!configured) return fallback;

  const domain = configured.split('@')[1]?.toLowerCase() ?? '';
  const blockedConsumerDomains = new Set([
    'gmail.com',
    'googlemail.com',
    'yahoo.com',
    'hotmail.com',
    'outlook.com',
    'live.com',
    'icloud.com',
    'aol.com',
  ]);
  if (blockedConsumerDomains.has(domain)) {
    return fallback;
  }
  return configured;
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  try {
    const resendKey = Deno.env.get('RESEND_API_KEY');
    if (!resendKey) {
      return json({
        emailSent: false,
        skipped: 'RESEND_API_KEY is not set on Supabase. Invite is saved; configure Resend to send emails.',
      });
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return json({ emailSent: false, error: 'Not authenticated — sign in and try again.' });
    }

    const { inviteId } = (await req.json()) as Body;
    if (!inviteId) {
      return json({ emailSent: false, error: 'inviteId is required' });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const appUrl = Deno.env.get('APP_URL') ?? 'http://localhost:5173';
    const configuredFrom = Deno.env.get('INVITE_FROM_EMAIL')?.trim();
    const fromEmail = resolveFromEmail();
    const usedFallbackFrom =
      !!configuredFrom &&
      configuredFrom !== fromEmail &&
      configuredFrom.includes('@');

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) {
      return json({ emailSent: false, error: 'Not authenticated — sign in and try again.' });
    }

    const admin = createClient(supabaseUrl, serviceKey);

    const { data: invite, error: inviteError } = await admin
      .from('invites')
      .select(
        'id, email, role, message, token, sender_id, project_id, sender:sender_id(full_name)',
      )
      .eq('id', inviteId)
      .maybeSingle();

    if (inviteError || !invite) {
      return json({
        emailSent: false,
        error: inviteError?.message ?? 'Invite not found',
      });
    }

    const { data: projectRow, error: projectError } = await admin
      .from('projects')
      .select('title, share_token')
      .eq('id', invite.project_id)
      .maybeSingle();

    if (projectError) {
      return json({
        emailSent: false,
        error: `Could not load project: ${projectError.message}`,
      });
    }

    const { data: senderRow } = await admin
      .from('users')
      .select('id')
      .eq('auth_id', authData.user.id)
      .maybeSingle();

    if (!senderRow || senderRow.id !== invite.sender_id) {
      return json({
        emailSent: false,
        error: 'Forbidden — you can only send email for invites you created.',
      });
    }

    const toEmail = invite.email?.trim();
    if (!toEmail || !toEmail.includes('@')) {
      return json({
        emailSent: false,
        skipped: 'Invite saved. SMS invites are stored only — email delivery requires an email address.',
      });
    }

    const sender = invite.sender as { full_name?: string } | null;
    const projectTitle = projectRow?.title ?? 'a project brief';
    const senderName = sender?.full_name ?? 'A LinqSync member';
    const shareToken = projectRow?.share_token;
    const briefUrl = shareToken ? `${appUrl}/brief/${encodeURIComponent(shareToken)}` : appUrl;
    const signupUrl = `${appUrl}/signup?email=${encodeURIComponent(toEmail)}`;

    const html = `
    <div style="font-family:sans-serif;max-width:520px;margin:0 auto">
      <div style="background:#1C2B3A;padding:16px 24px;border-radius:8px 8px 0 0">
        <span style="font-size:1.2rem;font-weight:800;color:#fff">linq<span style="color:#E87A3C">sync</span></span>
      </div>
      <div style="background:#fff;border:1px solid #E0DBD0;border-top:none;padding:24px;border-radius:0 0 8px 8px">
        <p style="color:#666;font-size:0.9rem;margin:0 0 16px">Hi,</p>
        <p style="font-size:1rem;color:#1C2B3A;margin:0 0 16px">
          <strong>${escapeHtml(senderName)}</strong> invited you to respond to a project brief on LinqSync:
          <em>${escapeHtml(projectTitle)}</em>
        </p>
        <p style="color:#666;font-size:0.9rem;margin:0 0 8px">Role: <strong>${escapeHtml(invite.role)}</strong></p>
        ${invite.message ? `<p style="background:#F7F5F0;border-radius:8px;padding:12px;font-size:0.9rem;color:#333;white-space:pre-wrap">${escapeHtml(invite.message)}</p>` : ''}
        <p style="margin:24px 0 12px">
          <a href="${escapeHtml(briefUrl)}" style="display:inline-block;background:#D4500A;color:#fff;text-decoration:none;padding:10px 20px;border-radius:7px;font-size:0.88rem;font-weight:600">
            View project brief →
          </a>
        </p>
        <p style="color:#666;font-size:0.85rem;margin:0 0 16px">
          New to LinqSync? <a href="${escapeHtml(signupUrl)}" style="color:#D4500A">Create a free account</a>
          using this email address to connect your invite.
        </p>
        <p style="color:#999;font-size:0.75rem;margin-top:24px">
          You received this because someone invited you on LinqSync.
        </p>
      </div>
    </div>`;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from: `LinqSync <${fromEmail}>`,
        to: [toEmail],
        subject: headerText(`${senderName} invited you to "${projectTitle}" on LinqSync`),
        html,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      let friendly = `Resend failed: ${errText}`;
      try {
        const parsed = JSON.parse(errText) as { message?: string };
        if (parsed.message) friendly = parsed.message;
      } catch {
        /* keep raw */
      }
      if (/only send testing emails to your own email/i.test(friendly)) {
        friendly +=
          ' Remove INVITE_FROM_EMAIL if it is @gmail.com. Without a verified domain, invites can only be emailed to your Resend account address, or share the brief link manually.';
      }
      return json({ emailSent: false, error: friendly });
    }

    return json({
      emailSent: true,
      ...(usedFallbackFrom
        ? {
            warning:
              'INVITE_FROM_EMAIL was @gmail.com (not allowed). Used onboarding@resend.dev instead — remove that secret or set notifications@your-verified-domain.com.',
          }
        : {}),
    });
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});
