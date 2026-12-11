/// <reference path="../deno.d.ts" />
// Single-file function (no _shared folder in Supabase Dashboard — deploy via CLI or paste this whole file).
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isValidInternationalPhone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || !/^[\d\s().+\-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxPerHour: number): boolean {
  const now = Date.now();
  const slot = rateLimitMap.get(key);
  if (!slot || now > slot.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + 3_600_000 });
    return true;
  }
  if (slot.count >= maxPerHour) return false;
  slot.count++;
  return true;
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

const APP_URL = () => Deno.env.get('APP_URL') ?? 'http://localhost:5173';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function markInviteResponded(
  supabase: { rpc: (name: string, args: Record<string, unknown>) => Promise<{ error: unknown }>; from: (t: string) => any },
  projectId: string,
  email: string,
  recipientId: string | null,
) {
  const { error: rpcErr } = await supabase.rpc('mark_invites_responded_for_email', {
    p_project_id: projectId,
    p_email: email,
  });
  if (!rpcErr) {
    if (recipientId) {
      await supabase
        .from('invites')
        .update({ recipient_id: recipientId })
        .eq('project_id', projectId)
        .ilike('email', email)
        .eq('status', 'accepted');
    }
    return;
  }

  await supabase
    .from('invites')
    .update({
      status: 'accepted',
      responded_at: new Date().toISOString(),
      ...(recipientId ? { recipient_id: recipientId } : {}),
    })
    .eq('project_id', projectId)
    .ilike('email', email)
    .eq('status', 'pending');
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
  responseId: string;
  projectId: string;
}) {
  const resendKey = Deno.env.get('RESEND_API_KEY');
  if (!resendKey) return;

  const bidLine = opts.bidAmount
    ? `<p><strong>Bid amount:</strong> $${opts.bidAmount.toLocaleString()}</p>`
    : '';

  const html = `
    <div style="font-family:sans-serif;max-width:520px;margin:0 auto">
      <div style="background:#1C2B3A;padding:16px 24px;border-radius:8px 8px 0 0">
        <span style="font-size:1.2rem;font-weight:800;color:#fff">linq<span style="color:#E87A3C">sync</span></span>
      </div>
      <div style="background:#fff;border:1px solid #E0DBD0;border-top:none;padding:24px;border-radius:0 0 8px 8px">
        <p style="color:#666;font-size:0.9rem;margin:0 0 16px">Hi ${opts.ownerName},</p>
        <p style="font-size:1rem;font-weight:600;color:#1C2B3A;margin:0 0 16px">
          New response on <em>${opts.projectTitle}</em>
        </p>
        <div style="background:#F7F5F0;border-radius:8px;padding:16px;margin-bottom:16px">
          <p style="margin:0 0 6px"><strong>${opts.responderName}</strong>${opts.responderFirm ? ` · ${opts.responderFirm}` : ''}</p>
          <p style="margin:0 0 6px;color:#666;font-size:0.85rem">${opts.responderRole} · ${opts.responderEmail}</p>
          ${bidLine}
          <p style="margin:12px 0 0;font-size:0.9rem;color:#333;border-top:1px solid #E0DBD0;padding-top:12px">${opts.message}</p>
        </div>
        <a href="${APP_URL()}/projects/${opts.projectId}"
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
        subject: `New response on "${opts.projectTitle}" — ${opts.responderName}`,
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
  const firm = body.firm?.trim();
  const role = body.role?.trim();
  const email = body.email?.trim();
  const phone = body.phone?.trim();
  const message = body.message?.trim();
  const bid_amount = body.bid_amount?.trim();
  const source = body.source ?? 'brief_link';

  const missing = (['share_token', 'name', 'role', 'email', 'message'] as const).filter(
    (f) => !body[f]?.trim(),
  );
  if (missing.length > 0) {
    return json({ error: `Missing required fields: ${missing.join(', ')}` }, 400);
  }

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Invalid email address' }, 400);
  }

  if (phone && !isValidInternationalPhone(phone)) {
    return json({ error: 'Invalid phone number. Use international format with country code.' }, 400);
  }

  if (message && message.length > 5000) {
    return json({ error: 'Message too long (max 5000 characters)' }, 400);
  }

  const ipHash = await hashIp(req);
  if (!checkRateLimit(`response:${ipHash}:${share_token}`, 3)) {
    return json({ error: 'Too many submissions. Please try again later.' }, 429);
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const { data: project, error: projErr } = await supabase
    .from('projects')
    .select('id, title, owner_id, share_enabled, response_form_enabled')
    .eq('share_token', share_token)
    .single();

  if (projErr || !project) {
    return json({ error: 'Project not found' }, 404);
  }
  if (!project.share_enabled) {
    return json({ error: 'Sharing is disabled for this project' }, 403);
  }
  if (!project.response_form_enabled) {
    return json({ error: 'Response form is closed' }, 403);
  }

  const emailNorm = email.toLowerCase();

  const { data: existingUser } = await supabase
    .from('users')
    .select('id')
    .eq('email', emailNorm)
    .maybeSingle();

  const { data: duplicate } = await supabase
    .from('guest_responses')
    .select('id')
    .eq('project_id', project.id)
    .eq('responder_email', emailNorm)
    .maybeSingle();

  if (duplicate) {
    await markInviteResponded(supabase, project.id, emailNorm, existingUser?.id ?? null);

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
      responder_id: existingUser?.id ?? null,
      responder_name: name,
      responder_firm: firm ?? null,
      responder_role: role,
      responder_email: emailNorm,
      responder_phone: phone ?? null,
      message: message!,
      bid_amount: bid_amount ? parseFloat(bid_amount) : null,
      status: 'new',
      ip_hash: ipHash,
      source,
    })
    .select('id')
    .single();

  if (insertErr || !response) {
    console.error('[handle-brief-response] insert:', insertErr);
    return json({ error: 'Failed to submit response. Please try again.' }, 500);
  }

  await markInviteResponded(supabase, project.id, emailNorm, existingUser?.id ?? null);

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
      responderName: name!,
      responderFirm: firm,
      responderRole: role!,
      responderEmail: emailNorm,
      message: message!,
      bidAmount: bid_amount ? parseFloat(bid_amount) : undefined,
      responseId: response.id,
      projectId: project.id,
    });
  }

  return json({
    success: true,
    response_id: response.id,
    is_member: !!existingUser,
    signup_url: `${APP_URL()}/signup?email=${encodeURIComponent(emailNorm)}`,
    message: 'Your response has been sent. The project owner will be in touch.',
  });
});
