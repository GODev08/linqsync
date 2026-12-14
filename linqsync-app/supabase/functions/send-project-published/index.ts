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
  projectId?: string;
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

function resolveFromEmail(): string {
  const configured = Deno.env.get('PUBLISH_FROM_EMAIL')?.trim();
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
  if (blockedConsumerDomains.has(domain)) return fallback;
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
        skipped:
          'RESEND_API_KEY is not set on Supabase. Project was published; configure Resend to send confirmation emails.',
      });
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return json({ emailSent: false, error: 'Not authenticated — sign in and try again.' }, 401);
    }

    const { projectId } = (await req.json()) as Body;
    if (!projectId) {
      return json({ emailSent: false, error: 'projectId is required' }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const appUrl = (Deno.env.get('APP_URL') ?? 'http://localhost:5173').replace(/\/$/, '');
    const configuredFrom = Deno.env.get('PUBLISH_FROM_EMAIL')?.trim();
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
      return json({ emailSent: false, error: 'Not authenticated — sign in and try again.' }, 401);
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: caller } = await admin
      .from('users')
      .select('id, full_name, email')
      .eq('auth_id', authData.user.id)
      .maybeSingle();
    if (!caller?.id) {
      return json({ emailSent: false, error: 'User profile not found.' }, 404);
    }

    const { data: project, error: projectError } = await admin
      .from('projects')
      .select('id, owner_id, title, share_token, created_at')
      .eq('id', projectId)
      .maybeSingle();
    if (projectError || !project) {
      return json({ emailSent: false, error: projectError?.message ?? 'Project not found.' }, 404);
    }
    if (project.owner_id !== caller.id) {
      return json({ emailSent: false, error: 'Forbidden — not your project.' }, 403);
    }

    const toEmail = caller.email?.trim();
    if (!toEmail || !toEmail.includes('@')) {
      return json({ emailSent: false, skipped: 'No valid owner email on profile.' });
    }

    const projectTitle = project.title ?? 'your project brief';
    const publishTime = new Date(project.created_at ?? Date.now()).toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    const roomUrl = `${appUrl}/projects/${project.id}`;
    const briefUrl = project.share_token ? `${appUrl}/brief/${project.share_token}` : `${appUrl}/dashboard`;

    const html = `
    <div style="font-family:sans-serif;max-width:520px;margin:0 auto">
      <div style="background:#1C2B3A;padding:16px 24px;border-radius:8px 8px 0 0">
        <span style="font-size:1.2rem;font-weight:800;color:#fff">linq<span style="color:#E87A3C">sync</span></span>
      </div>
      <div style="background:#fff;border:1px solid #E0DBD0;border-top:none;padding:24px;border-radius:0 0 8px 8px">
        <p style="color:#666;font-size:0.9rem;margin:0 0 16px">Hi ${escapeHtml(caller.full_name ?? 'there')},</p>
        <p style="font-size:1rem;color:#1C2B3A;margin:0 0 14px">
          Your project brief <strong>"${escapeHtml(projectTitle)}"</strong> was published successfully.
        </p>
        <p style="color:#666;font-size:0.9rem;margin:0 0 20px">
          Published at: <strong>${escapeHtml(publishTime)}</strong>
        </p>
        <p style="margin:0 0 10px">
          <a href="${escapeHtml(roomUrl)}" style="display:inline-block;background:#D4500A;color:#fff;text-decoration:none;padding:10px 20px;border-radius:7px;font-size:0.88rem;font-weight:600">
            Open collaboration room →
          </a>
        </p>
        <p style="margin:0 0 10px">
          <a href="${escapeHtml(briefUrl)}" style="display:inline-block;background:#1C2B3A;color:#fff;text-decoration:none;padding:10px 20px;border-radius:7px;font-size:0.88rem;font-weight:600">
            View public brief →
          </a>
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
        subject: headerText(`Published: "${projectTitle}"`),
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
          ' Without a verified domain, Resend can only deliver to your Resend account email.';
      }
      return json({ emailSent: false, error: friendly });
    }

    return json({
      emailSent: true,
      ...(usedFallbackFrom
        ? {
            warning:
              'PUBLISH_FROM_EMAIL was a consumer domain. Used onboarding@resend.dev instead.',
          }
        : {}),
    });
  } catch (err) {
    return json({ emailSent: false, error: (err as Error).message }, 500);
  }
});
