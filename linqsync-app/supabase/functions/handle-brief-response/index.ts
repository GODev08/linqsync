/// <reference path="../deno.d.ts" />
// Single-file function (no _shared imports) so it can also be pasted into the Supabase Dashboard.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { parseShareTag } from '../_shared/shareTag.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Rate limits, counted from guest_responses (shared by every function instance).
const MAX_PER_IP_PER_PROJECT_HOUR = 3;
const MAX_PER_IP_HOUR = 10;
const MAX_PER_PROJECT_HOUR = 30;

const LIMITS = { name: 200, firm: 200, role: 100, email: 254, phone: 40, message: 5000, source: 40 };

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

/** Escape LIKE wildcards so a user-typed email matches literally. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function isValidInternationalPhone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || !/^[\d\s().+-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

async function hashIp(req: Request): Promise<string> {
  const salt = Deno.env.get('IP_SALT') ?? 'linqsync-dev-salt';
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0].trim() ??
    req.headers.get('x-real-ip') ??
    'unknown';
  const data = new TextEncoder().encode(ip + salt);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

function resolveFromEmail(): string {
  const configured = Deno.env.get('INVITE_FROM_EMAIL')?.trim();
  const fallback = 'onboarding@resend.dev';
  if (!configured) return fallback;
  const domain = configured.split('@')[1]?.toLowerCase() ?? '';
  const blocked = new Set([
    'gmail.com',
    'googlemail.com',
    'yahoo.com',
    'hotmail.com',
    'outlook.com',
    'live.com',
    'icloud.com',
  ]);
  if (blocked.has(domain)) return fallback;
  return configured;
}

const APP_URL = () => (Deno.env.get('APP_URL') ?? 'http://localhost:5173').replace(/\/$/, '');

type Admin = ReturnType<typeof createClient>;

/**
 * The member's profile id ONLY when the request carries a valid session for
 * the same email that was typed into the form. Anyone can type an email; only
 * its owner can prove it.
 */
async function verifiedResponderId(req: Request, supabase: Admin, emailNorm: string): Promise<string | null> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const { data, error } = await supabase.auth.getUser(authHeader.slice(7));
  if (error || !data?.user?.email) return null;
  if (data.user.email.trim().toLowerCase() !== emailNorm) return null;
  const { data: profile } = await supabase
    .from('users')
    .select('id')
    .eq('auth_id', data.user.id)
    .maybeSingle();
  return (profile?.id as string | undefined) ?? null;
}

async function markInviteResponded(supabase: Admin, projectId: string, emailNorm: string, responderId: string) {
  const { error } = await supabase.rpc('mark_invites_responded_for_email', {
    p_project_id: projectId,
    p_email: emailNorm,
  });
  if (error) {
    console.warn('[handle-brief-response] mark_invites_responded_for_email:', error.message);
    return;
  }
  await supabase
    .from('invites')
    .update({ recipient_id: responderId })
    .eq('project_id', projectId)
    .ilike('email', escapeLike(emailNorm))
    .is('recipient_id', null);
}

async function countRecent(
  supabase: Admin,
  since: string,
  filter: { ip_hash?: string; project_id?: string },
): Promise<number> {
  let query = supabase
    .from('guest_responses')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', since);
  if (filter.ip_hash) query = query.eq('ip_hash', filter.ip_hash);
  if (filter.project_id) query = query.eq('project_id', filter.project_id);
  const { count, error } = await query;
  if (error) throw new Error(`rate limit check failed: ${error.message}`);
  return count ?? 0;
}

type ResponseBody = {
  share_token?: string;
  name?: string;
  firm?: string;
  role?: string;
  email?: string;
  phone?: string;
  message?: string;
  bid_amount?: string;
  source?: string;
  via?: string;
};

async function notifyOwner(opts: {
  ownerEmail: string;
  ownerName: string;
  projectTitle: string;
  responderName: string;
  responderFirm?: string;
  responderRole: string;
  responderEmail: string;
  message: string;
  bidAmount?: number;
  projectId: string;
}) {
  const resendKey = Deno.env.get('RESEND_API_KEY');
  if (!resendKey) return;

  const bidLine = opts.bidAmount !== undefined
    ? `<p><strong>Bid amount:</strong> $${escapeHtml(opts.bidAmount.toLocaleString('en-US'))}</p>`
    : '';
  const projectUrl = `${APP_URL()}/projects/${encodeURIComponent(opts.projectId)}`;

  const html = `
    <div style="font-family:sans-serif;max-width:520px;margin:0 auto">
      <div style="background:#1C2B3A;padding:16px 24px;border-radius:8px 8px 0 0">
        <span style="font-size:1.2rem;font-weight:800;color:#fff">linq<span style="color:#E87A3C">sync</span></span>
      </div>
      <div style="background:#fff;border:1px solid #E0DBD0;border-top:none;padding:24px;border-radius:0 0 8px 8px">
        <p style="color:#666;font-size:0.9rem;margin:0 0 16px">Hi ${escapeHtml(opts.ownerName)},</p>
        <p style="font-size:1rem;font-weight:600;color:#1C2B3A;margin:0 0 16px">
          New response on <em>${escapeHtml(opts.projectTitle)}</em>
        </p>
        <div style="background:#F7F5F0;border-radius:8px;padding:16px;margin-bottom:16px">
          <p style="margin:0 0 6px"><strong>${escapeHtml(opts.responderName)}</strong>${opts.responderFirm ? ` · ${escapeHtml(opts.responderFirm)}` : ''}</p>
          <p style="margin:0 0 6px;color:#666;font-size:0.85rem">${escapeHtml(opts.responderRole)} · ${escapeHtml(opts.responderEmail)}</p>
          ${bidLine}
          <p style="margin:12px 0 0;font-size:0.9rem;color:#333;border-top:1px solid #E0DBD0;padding-top:12px;white-space:pre-wrap">${escapeHtml(opts.message)}</p>
        </div>
        <a href="${escapeHtml(projectUrl)}"
           style="display:inline-block;background:#D4500A;color:#fff;text-decoration:none;padding:10px 20px;border-radius:7px;font-size:0.88rem;font-weight:600">
          View project in LinqSync →
        </a>
      </div>
    </div>`;

  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from: `LinqSync <${resolveFromEmail()}>`,
        to: [opts.ownerEmail],
        subject: headerText(`New response on "${opts.projectTitle}" — ${opts.responderName}`),
        html,
      }),
    });
  } catch (err) {
    console.error('[handle-brief-response] Resend error:', err);
  }
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return json({}, 200);
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  let body: ResponseBody;
  try {
    body = (await req.json()) as ResponseBody;
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const share_token = body.share_token?.trim();
  const name = body.name?.trim();
  const firm = body.firm?.trim() || undefined;
  const role = body.role?.trim();
  const email = body.email?.trim();
  const phone = body.phone?.trim() || undefined;
  const message = body.message?.trim();
  const bid_amount = body.bid_amount?.trim();
  const source = (body.source?.trim() || 'brief_link').slice(0, LIMITS.source);

  if (!share_token || !name || !role || !email || !message) {
    const missing = (['share_token', 'name', 'role', 'email', 'message'] as const).filter(
      (f) => !body[f]?.trim(),
    );
    return json({ error: `Missing required fields: ${missing.join(', ')}` }, 400);
  }

  if (email.length > LIMITS.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Invalid email address' }, 400);
  }
  if (phone && (phone.length > LIMITS.phone || !isValidInternationalPhone(phone))) {
    return json({ error: 'Invalid phone number. Use international format with country code.' }, 400);
  }
  if (name.length > LIMITS.name || (firm?.length ?? 0) > LIMITS.firm || role.length > LIMITS.role) {
    return json({ error: 'Name, firm or role is too long' }, 400);
  }
  if (message.length > LIMITS.message) {
    return json({ error: 'Message too long (max 5000 characters)' }, 400);
  }

  let bidAmount: number | undefined;
  if (bid_amount) {
    bidAmount = Number(bid_amount.replace(/[$,\s]/g, ''));
    if (!Number.isFinite(bidAmount) || bidAmount < 0 || bidAmount >= 1e12) {
      return json({ error: 'Invalid bid amount' }, 400);
    }
    bidAmount = Math.round(bidAmount * 100) / 100;
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const { data: project, error: projErr } = await supabase
    .from('projects')
    .select('id, title, owner_id, share_enabled, response_form_enabled')
    .eq('share_token', share_token)
    .maybeSingle();

  if (projErr || !project) {
    return json({ error: 'Project not found' }, 404);
  }
  if (!project.share_enabled) {
    return json({ error: 'Sharing is disabled for this project' }, 403);
  }
  if (!project.response_form_enabled) {
    return json({ error: 'Response form is closed' }, 403);
  }

  const ipHash = await hashIp(req);
  const since = new Date(Date.now() - 3_600_000).toISOString();
  try {
    const [perIpProject, perIp, perProject] = await Promise.all([
      countRecent(supabase, since, { ip_hash: ipHash, project_id: project.id }),
      countRecent(supabase, since, { ip_hash: ipHash }),
      countRecent(supabase, since, { project_id: project.id }),
    ]);
    if (
      perIpProject >= MAX_PER_IP_PER_PROJECT_HOUR
      || perIp >= MAX_PER_IP_HOUR
      || perProject >= MAX_PER_PROJECT_HOUR
    ) {
      return json({ error: 'Too many submissions. Please try again later.' }, 429);
    }
  } catch (err) {
    console.error('[handle-brief-response]', err);
    return json({ error: 'Failed to submit response. Please try again.' }, 500);
  }

  const emailNorm = email.toLowerCase();
  const responderId = await verifiedResponderId(req, supabase, emailNorm);

  const { data: duplicate } = await supabase
    .from('guest_responses')
    .select('id')
    .eq('project_id', project.id)
    .eq('responder_email', emailNorm)
    .limit(1)
    .maybeSingle();

  if (duplicate) {
    if (responderId) await markInviteResponded(supabase, project.id, emailNorm, responderId);
    return json({
      success: true,
      message: 'Your response has already been received. The project owner will be in touch.',
      already_submitted: true,
    });
  }

  const { data: response, error: insertErr } = await supabase
    .from('guest_responses')
    .insert({
      project_id: project.id,
      responder_id: responderId,
      responder_name: name,
      responder_firm: firm ?? null,
      responder_role: role,
      responder_email: emailNorm,
      responder_phone: phone ?? null,
      message,
      bid_amount: bidAmount ?? null,
      status: 'new',
      ip_hash: ipHash,
      source,
      referral_tag: parseShareTag(body.via),
    })
    .select('id')
    .single();

  if (insertErr || !response) {
    console.error('[handle-brief-response] insert:', insertErr);
    return json({ error: 'Failed to submit response. Please try again.' }, 500);
  }

  if (responderId) await markInviteResponded(supabase, project.id, emailNorm, responderId);

  const { data: owner } = await supabase
    .from('users')
    .select('email, full_name')
    .eq('id', project.owner_id)
    .single();

  if (owner?.email) {
    await notifyOwner({
      ownerEmail: owner.email,
      ownerName: owner.full_name,
      projectTitle: project.title,
      responderName: name,
      responderFirm: firm,
      responderRole: role,
      responderEmail: emailNorm,
      message,
      bidAmount,
      projectId: project.id,
    });
  }

  return json({
    success: true,
    response_id: response.id,
    signup_url: `${APP_URL()}/signup?email=${encodeURIComponent(emailNorm)}`,
    message: 'Your response has been sent. The project owner will be in touch.',
  });
});
