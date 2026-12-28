/// <reference path="../deno.d.ts" />
// Single-file function (no _shared folder in Supabase Dashboard — deploy via CLI or paste this whole file).
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { parseShareTag } from '../_shared/shareTag.ts';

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

const APP_URL = () => Deno.env.get('APP_URL') ?? 'http://localhost:5173';

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return json({}, 200);
  }

  let token: string | null = null;
  let source = 'direct';
  let via: string | null = null;

  if (req.method === 'GET') {
    const url = new URL(req.url);
    token = url.searchParams.get('token');
    source = url.searchParams.get('source') ?? 'direct';
    via = parseShareTag(url.searchParams.get('via'));
  } else if (req.method === 'POST') {
    try {
      const body = (await req.json()) as { token?: string; source?: string; via?: string };
      token = body.token?.trim() ?? null;
      source = body.source ?? 'brief';
      via = parseShareTag(body.via);
    } catch {
      return json({ error: 'Invalid JSON body' }, 400);
    }
  } else {
    return json({ error: 'Method not allowed' }, 405);
  }

  if (!token) {
    return json({ error: 'Missing share token' }, 400);
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const { data: project, error: projErr } = await supabase
    .from('projects')
    .select(
      `
      id, title, project_type, location, budget_estimate,
      description, roles_needed, status, bid_deadline,
      share_enabled, response_form_enabled, brief_view_count,
      owner_id, attachments,
      owner:users!projects_owner_id_fkey (
        full_name, role, specialty, firm_name, avatar_url, linqsync_handle
      )
    `,
    )
    // projects has two foreign keys to users (owner_id, fee_agreement_user_id),
    // so the embed must name the constraint or PostgREST rejects it (PGRST201).
    .eq('share_token', token)
    .eq('share_enabled', true)
    .maybeSingle();

  if (projErr) {
    console.error('[handle-brief-view] project query failed:', projErr);
    return json({ error: 'Could not load this brief. Please try again.' }, 500);
  }
  if (!project) {
    return json({ error: 'Project brief not found or sharing is disabled' }, 404);
  }

  const { data: chunks } = await supabase
    .from('project_chunks')
    .select('id, chunk_type, title, body, attachments, sort_order, status')
    .eq('project_id', project.id)
    .eq('visible_to_guests', true)
    .eq('status', 'complete')
    .order('sort_order', { ascending: true });

  const ipHash = await hashIp(req);
  const logView = supabase
    .from('project_brief_views')
    .insert({
      project_id: project.id,
      viewer_id: null,
      ip_hash: ipHash,
      referral_source: source,
      user_agent: req.headers.get('user-agent') ?? null,
      referral_tag: via,
    })
    .then(({ error }) => {
      if (error) console.error('[handle-brief-view] log error:', error);
    });

  // Active referral commission shown to guests (amount + split only).
  const [{ data: commission }] = await Promise.all([
    supabase
      .from('post_commissions')
      .select('total_cents, referrer_pct, upline_pct, platform_pct')
      .eq('project_id', project.id)
      .eq('is_active', true)
      .maybeSingle(),
    logView, // awaited: the runtime may stop as soon as the response is sent
  ]);

  const ownerRel = (project as unknown as { owner?: Record<string, unknown> | Record<string, unknown>[] }).owner;
  const owner = Array.isArray(ownerRel) ? ownerRel[0] : ownerRel;

  return json({
    project: {
      id: project.id,
      title: project.title,
      project_type: project.project_type,
      location: project.location,
      budget_estimate: project.budget_estimate,
      description: project.description,
      roles_needed: project.roles_needed,
      status: project.status,
      bid_deadline: project.bid_deadline,
      response_form_enabled: project.response_form_enabled,
      attachments: project.attachments ?? [],
      view_count: (project.brief_view_count ?? 0) + 1,
    },
    chunks: chunks ?? [],
    commission: commission ?? null,
    owner: {
      id: project.owner_id,
      name: owner?.full_name,
      role: owner?.role,
      specialty: owner?.specialty,
      firm: owner?.firm_name,
      avatar_url: owner?.avatar_url,
      handle: owner?.linqsync_handle,
    },
    meta: {
      share_token: token,
      response_form: project.response_form_enabled,
      signup_url: `${APP_URL()}/signup?email=`,
    },
  });
});
