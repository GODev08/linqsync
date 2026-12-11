// ============================================================
//  LINQSYNC — GUEST BRIEF EDGE FUNCTIONS
//  Two functions, deploy both:
//
//  supabase/functions/handle-brief-view/index.ts
//  supabase/functions/handle-brief-response/index.ts
//
//  These run without user auth (guests have no JWT).
//  They use the service role key to read/write safely,
//  and validate access via the project's share_token.
// ============================================================

import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const RESEND_API_KEY = process.env.RESEND_API_KEY!;
const APP_URL        = process.env.APP_URL ?? 'https://linqsync.com';

// ─── Rate limit store (in-memory, resets per function instance) ───────────────
// For production: swap with Supabase KV or Upstash Redis
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxPerHour: number): boolean {
  const now  = Date.now();
  const slot = rateLimitMap.get(key);
  if (!slot || now > slot.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + 3_600_000 });
    return true;
  }
  if (slot.count >= maxPerHour) return false;
  slot.count++;
  return true;
}

function hashIp(req: Request): string {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0].trim() ??
    req.headers.get('x-real-ip') ?? 'unknown';
  return createHash('sha256').update(ip + process.env.IP_SALT!).digest('hex').slice(0, 16);
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}


// ══════════════════════════════════════════════════════════════
//  FUNCTION 1: handle-brief-view
//  GET /handle-brief-view?token=<share_token>&source=<source>
//
//  Returns the public project data + visible chunks + owner card.
//  Logs the view. No auth required.
// ══════════════════════════════════════════════════════════════
export async function handleBriefView(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return json({}, 200);
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);

  const url   = new URL(req.url);
  const token = url.searchParams.get('token');
  const source = url.searchParams.get('source') ?? 'direct';

  if (!token) return json({ error: 'Missing share token' }, 400);

  // ── Fetch project by share_token ──────────────────────────────────────────
  const { data: project, error: projErr } = await supabase
    .from('projects')
    .select(`
      id, title, project_type, location, budget_estimate,
      description, roles_needed, status, bid_deadline,
      share_enabled, response_form_enabled, brief_view_count,
      owner_id,
      users!inner (
        full_name, role, specialty, firm_name, avatar_url, linqsync_handle,
        professional_cards ( share_token, headline, specialties )
      )
    `)
    .eq('share_token', token)
    .eq('share_enabled', true)
    .single();

  if (projErr || !project) {
    return json({ error: 'Project brief not found or sharing is disabled' }, 404);
  }

  // ── Fetch visible chunks ──────────────────────────────────────────────────
  const { data: chunks } = await supabase
    .from('project_chunks')
    .select('id, chunk_type, title, body, attachments, sort_order, status')
    .eq('project_id', project.id)
    .eq('visible_to_guests', true)
    .eq('status', 'complete')     // only show complete chunks to guests
    .order('sort_order', { ascending: true });

  // ── Log the view (fire and forget — don't block the response) ─────────────
  const ipHash = hashIp(req);

  supabase.from('project_brief_views').insert({
    project_id:      project.id,
    viewer_id:       null,            // anonymous — no auth token
    ip_hash:         ipHash,
    referral_source: source,
    user_agent:      req.headers.get('user-agent') ?? null,
  }).then(({ error }) => {
    if (error) console.error('[BriefView] Log error:', error);
  });

  // ── Return public payload ─────────────────────────────────────────────────
  return json({
    project: {
      id:                    project.id,
      title:                 project.title,
      project_type:          project.project_type,
      location:              project.location,
      budget_estimate:       project.budget_estimate,
      roles_needed:          project.roles_needed,
      status:                project.status,
      bid_deadline:          project.bid_deadline,
      response_form_enabled: project.response_form_enabled,
      view_count:            project.brief_view_count + 1,
    },
    chunks: chunks ?? [],
    owner: {
      name:         (project as any).users?.full_name,
      role:         (project as any).users?.role,
      specialty:    (project as any).users?.specialty,
      firm:         (project as any).users?.firm_name,
      avatar_url:   (project as any).users?.avatar_url,
      handle:       (project as any).users?.linqsync_handle,
      card_url:     `${APP_URL}/card/${(project as any).users?.professional_cards?.[0]?.share_token}`,
    },
    meta: {
      share_token:   token,
      response_form: project.response_form_enabled,
      join_url:      `${APP_URL}/join?ref=${token}&source=brief`,
    },
  });
}


// ══════════════════════════════════════════════════════════════
//  FUNCTION 2: handle-brief-response
//  POST /handle-brief-response
//  Body: {
//    share_token, name, firm, role, email, phone?,
//    message, bid_amount?, source?
//  }
//
//  Accepts responses from anyone — member or non-member.
//  Rate limits by IP. Notifies owner via Resend email.
//  No auth required.
// ══════════════════════════════════════════════════════════════
export async function handleBriefResponse(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return json({}, 200);
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let body: Record<string, string>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const {
    share_token, name, firm, role, email,
    phone, message, bid_amount, source
  } = body;

  // ── Validate required fields ──────────────────────────────────────────────
  const missing = (['share_token','name','role','email','message'] as const)
    .filter(f => !body[f]?.trim());
  if (missing.length > 0) {
    return json({ error: `Missing required fields: ${missing.join(', ')}` }, 400);
  }

  // Basic email format check
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Invalid email address' }, 400);
  }

  // Message length guard
  if (message.length > 5000) {
    return json({ error: 'Message too long (max 5000 characters)' }, 400);
  }

  // ── Rate limit: max 3 responses per IP per hour ───────────────────────────
  const ipHash = hashIp(req);
  if (!checkRateLimit(`response:${ipHash}:${share_token}`, 3)) {
    return json({ error: 'Too many submissions. Please try again later.' }, 429);
  }

  // ── Verify project exists and accepts responses ───────────────────────────
  const { data: project, error: projErr } = await supabase
    .from('projects')
    .select('id, title, owner_id, share_enabled, response_form_enabled')
    .eq('share_token', share_token)
    .single();

  if (projErr || !project) return json({ error: 'Project not found' }, 404);
  if (!project.share_enabled) return json({ error: 'Sharing is disabled for this project' }, 403);
  if (!project.response_form_enabled) return json({ error: 'Response form is closed' }, 403);

  // ── Check if the email belongs to an existing member ─────────────────────
  const { data: existingUser } = await supabase
    .from('users')
    .select('id')
    .eq('email', email.toLowerCase().trim())
    .maybeSingle();

  // ── Prevent duplicate responses from same email on same project ───────────
  const { data: duplicate } = await supabase
    .from('guest_responses')
    .select('id')
    .eq('project_id', project.id)
    .eq('responder_email', email.toLowerCase().trim())
    .maybeSingle();

  if (duplicate) {
    return json({
      success: true,
      message: 'Your response has already been received. The project owner will be in touch.',
      already_submitted: true,
    });
  }

  // ── Insert the response ───────────────────────────────────────────────────
  const { data: response, error: insertErr } = await supabase
    .from('guest_responses')
    .insert({
      project_id:     project.id,
      responder_id:   existingUser?.id ?? null,
      responder_name: name.trim(),
      responder_firm: firm?.trim() ?? null,
      responder_role: role.trim(),
      responder_email: email.toLowerCase().trim(),
      responder_phone: phone?.trim() ?? null,
      message:        message.trim(),
      bid_amount:     bid_amount ? parseFloat(bid_amount) : null,
      status:         'new',
      ip_hash:        ipHash,
      source:         source ?? 'brief_link',
    })
    .select('id')
    .single();

  if (insertErr || !response) {
    console.error('[BriefResponse] Insert error:', insertErr);
    return json({ error: 'Failed to submit response. Please try again.' }, 500);
  }

  // ── Fetch owner's email for notification ──────────────────────────────────
  const { data: owner } = await supabase
    .from('users')
    .select('email, full_name')
    .eq('id', project.owner_id)
    .single();

  // ── Send email to project owner via Resend ────────────────────────────────
  if (owner?.email) {
    await sendOwnerNotificationEmail({
      ownerEmail:   owner.email,
      ownerName:    owner.full_name,
      projectTitle: project.title,
      responderName: name,
      responderFirm: firm,
      responderRole: role,
      responderEmail: email,
      message,
      bidAmount:    bid_amount ? parseFloat(bid_amount) : undefined,
      responseId:   response.id,
      projectId:    project.id,
    });
  }

  // ── Return success ────────────────────────────────────────────────────────
  return json({
    success: true,
    response_id:    response.id,
    is_member:      !!existingUser,
    join_url:       `${APP_URL}/join?ref=${share_token}&email=${encodeURIComponent(email)}&source=response`,
    message:        'Your response has been sent. The project owner will be in touch.',
  });
}


// ─── Email helper ─────────────────────────────────────────────────────────────
async function sendOwnerNotificationEmail(opts: {
  ownerEmail:     string;
  ownerName:      string;
  projectTitle:   string;
  responderName:  string;
  responderFirm?: string;
  responderRole:  string;
  responderEmail: string;
  message:        string;
  bidAmount?:     number;
  responseId:     string;
  projectId:      string;
}) {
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
        <a href="${APP_URL}/projects/${opts.projectId}/responses/${opts.responseId}"
           style="display:inline-block;background:#D4500A;color:#fff;text-decoration:none;padding:10px 20px;border-radius:7px;font-size:0.88rem;font-weight:600">
          View response in LinqSync →
        </a>
        <p style="color:#999;font-size:0.75rem;margin-top:24px">
          You received this because someone responded to your project brief link. 
          <a href="${APP_URL}/settings/notifications" style="color:#D4500A">Manage notifications</a>
        </p>
      </div>
    </div>`;

  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from:    'LinqSync <notifications@linqsync.com>',
        to:      [opts.ownerEmail],
        subject: `New response on "${opts.projectTitle}" — ${opts.responderName}`,
        html,
      }),
    });
  } catch (err) {
    console.error('[Resend] Email send failed:', err);
    // Non-fatal — response is already saved in DB
  }
}


// ══════════════════════════════════════════════════════════════
//  ROUTER — single entry point for both functions
//  Supabase Edge Functions need one export default per file.
//  Deploy as two separate functions (one per directory) in production.
// ══════════════════════════════════════════════════════════════
export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  if (url.pathname.endsWith('/handle-brief-view')) {
    return handleBriefView(req);
  }
  if (url.pathname.endsWith('/handle-brief-response')) {
    return handleBriefResponse(req);
  }

  return new Response('Not found', { status: 404 });
}
