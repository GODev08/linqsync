-- Helper: set optional project columns when migrations have been applied
CREATE OR REPLACE FUNCTION public.seed_demo_project_extras(
  p_project_id UUID,
  p_owner_id UUID,
  p_authority_type TEXT,
  p_linqsync_fee_pct NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'open_to_linqsync_partnership'
  ) THEN
    UPDATE public.projects SET open_to_linqsync_partnership = true WHERE id = p_project_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'authority_type'
  ) THEN
    UPDATE public.projects
    SET
      authority_type = p_authority_type,
      authority_declared_at = now(),
      authority_post_verified = false
    WHERE id = p_project_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'fee_agreement_accepted'
  ) THEN
    UPDATE public.projects
    SET
      fee_agreement_accepted = true,
      fee_agreement_accepted_at = now(),
      fee_agreement_user_id = p_owner_id,
      linqsync_fee_pct = p_linqsync_fee_pct
    WHERE id = p_project_id;
  END IF;
END;
$$;

-- ============================================================
--  Seed real dashboard / collaboration-room test projects
--  Run in Supabase SQL Editor (after base schema + migrations).
--
--  Creates two active briefs per member in public.users:
--    1. Riverside Commons Phase 2  — full pipeline (guest responses + bids)
--    2. Oak Hill Stormwater System — earlier-stage activity
--
--  Safe to re-run: removes prior seed briefs by title per owner first.
--  Bids require at least one other user in public.users (second account).
-- ============================================================

DO $$
DECLARE
  owner_rec RECORD;
  proj_riverside UUID;
  proj_oak UUID;
  bidder_rec RECORD;
  bidder_ids UUID[] := ARRAY[]::UUID[];
  i INT;
BEGIN
  -- Collect member IDs that can act as bidders (anyone except the project owner per row)
  SELECT COALESCE(array_agg(id ORDER BY created_at), ARRAY[]::UUID[])
  INTO bidder_ids
  FROM public.users;

  IF array_length(bidder_ids, 1) IS NULL OR array_length(bidder_ids, 1) < 1 THEN
    RAISE EXCEPTION 'No rows in public.users — sign up at least one member first, then re-run this script.';
  END IF;

  FOR owner_rec IN
    SELECT id, email, full_name
    FROM public.users
    ORDER BY created_at
  LOOP
    -- Remove previous seed briefs for this owner (cascades chunks, bids, commissions, etc.)
    DELETE FROM public.projects
    WHERE owner_id = owner_rec.id
      AND title IN ('Riverside Commons Phase 2', 'Oak Hill Stormwater System');

    -- ── Project 1: Riverside Commons Phase 2 ─────────────────────
    INSERT INTO public.projects (
      owner_id,
      title,
      project_type,
      location,
      budget_estimate,
      description,
      roles_needed,
      visibility,
      status,
      bid_deadline,
      share_token,
      share_enabled,
      response_form_enabled,
      brief_view_count
    ) VALUES (
      owner_rec.id,
      'Riverside Commons Phase 2',
      'Mixed-Use Development',
      'Austin, TX',
      4200000,
      '120-unit mixed-use development with ground-floor retail on a 2.4-acre site.',
      ARRAY['general_contractor', 'architect'],
      'open_bids',
      'active',
      now() + INTERVAL '45 days',
      substr(md5(owner_rec.id::text || '-riverside'), 1, 12),
      true,
      true,
      14
    )
    RETURNING id INTO proj_riverside;

    PERFORM public.seed_demo_project_extras(proj_riverside, owner_rec.id, 'developer_gc', 6.50);

    -- Trigger seeds default chunks — fill in brief content
    UPDATE public.project_chunks SET
      title = '📋 Project overview',
      body = '120-unit mixed-use development with ground-floor retail on a 2.4-acre site. Phase 2 adds 80 residential units and 12,000 SF commercial. Seeking GC and architect partners for design-build delivery.',
      status = 'complete',
      visible_to_guests = true,
      sort_order = 0
    WHERE project_id = proj_riverside AND chunk_type = 'overview';

    UPDATE public.project_chunks SET
      title = '💰 Budget & financing',
      body = 'Total budget $4.2M. Construction loan committed at 75% LTC. Equity stack in place — details available to qualified respondents under NDA.',
      status = 'complete',
      visible_to_guests = true,
      sort_order = 1
    WHERE project_id = proj_riverside AND chunk_type = 'budget';

    UPDATE public.project_chunks SET
      title = '📅 Timeline',
      body = 'Bids due within 45 days. Permitting Q1 2026 · Ground break April 2026 · Certificate of occupancy Q4 2027.',
      status = 'complete',
      visible_to_guests = true,
      sort_order = 2
    WHERE project_id = proj_riverside AND chunk_type = 'timeline';

    UPDATE public.project_chunks SET
      body = 'General contractor (design-build) and licensed architect for mixed-use shell and core.',
      status = 'complete',
      visible_to_guests = true,
      sort_order = 4
    WHERE project_id = proj_riverside AND chunk_type = 'roles';

    INSERT INTO public.post_commissions (
      project_id,
      owner_id,
      total_cents,
      referrer_pct,
      upline_pct,
      platform_pct,
      trigger_event,
      eligibility,
      terms,
      is_active
    ) VALUES (
      proj_riverside,
      owner_rec.id,
      250000,
      80.00,
      15.00,
      5.00,
      'contract_signing',
      'any_member',
      'Paid to whoever brings the winning GC on contract signing.',
      true
    );

    INSERT INTO public.guest_responses (
      project_id, responder_name, responder_firm, responder_role, responder_email,
      message, bid_amount, status, source
    ) VALUES
      (
        proj_riverside,
        'Alex Morgan',
        'Summit Design Build',
        'General Contractor',
        'alex@summitdb.com',
        'We have delivered three mixed-use projects in Austin over the last five years. Happy to provide references and a preliminary schedule.',
        3950000,
        'new',
        'brief_link'
      ),
      (
        proj_riverside,
        'Priya Nair',
        'Nair Architecture',
        'Architect',
        'priya@nairarch.com',
        'Our studio specializes in urban infill mixed-use. We can join your team for design development through CA.',
        NULL,
        'read',
        'brief_link'
      ),
      (
        proj_riverside,
        'Jordan Lee',
        'Lee Construction Group',
        'General Contractor',
        'jordan@leeconstruction.com',
        'Interested in a design-build delivery. Can meet next week to walk the site.',
        4100000,
        'shortlisted',
        'brief_link'
      );

    INSERT INTO public.invites (
      project_id, sender_id, email, role, message, status
    ) VALUES
      (
        proj_riverside,
        owner_rec.id,
        'gc.partner@example.com',
        'general_contractor',
        'We would like you to review our Riverside Commons Phase 2 brief.',
        'pending'
      ),
      (
        proj_riverside,
        owner_rec.id,
        'architect@example.com',
        'architect',
        'Please take a look at our mixed-use brief and let us know if you are interested.',
        'pending'
      );

    -- Member bids (needs other users besides owner)
    i := 0;
    FOR bidder_rec IN
      SELECT id, full_name
      FROM public.users
      WHERE id <> owner_rec.id
      ORDER BY created_at
      LIMIT 4
    LOOP
      i := i + 1;
      INSERT INTO public.bids (
        project_id, bidder_id, amount, proposal, status
      ) VALUES (
        proj_riverside,
        bidder_rec.id,
        CASE i
          WHEN 1 THEN 3985000
          WHEN 2 THEN 4010000
          WHEN 3 THEN 3890000
          ELSE 4050000
        END,
        CASE i
          WHEN 1 THEN 'Initial proposal with phased schedule and value-engineering options.'
          WHEN 2 THEN 'Design-assist GC proposal; can mobilize within 60 days of award.'
          WHEN 3 THEN 'Shortlisted — strongest past performance on similar mixed-use work.'
          ELSE 'Declined — capacity constraints this quarter.'
        END,
        CASE i
          WHEN 1 THEN 'submitted'::bid_status
          WHEN 2 THEN 'under_review'::bid_status
          WHEN 3 THEN 'shortlisted'::bid_status
          ELSE 'rejected'::bid_status
        END
      );
    END LOOP;

    -- ── Project 2: Oak Hill Stormwater System ────────────────────
    INSERT INTO public.projects (
      owner_id,
      title,
      project_type,
      location,
      budget_estimate,
      description,
      roles_needed,
      visibility,
      status,
      bid_deadline,
      share_token,
      share_enabled,
      response_form_enabled,
      brief_view_count
    ) VALUES (
      owner_rec.id,
      'Oak Hill Stormwater System',
      'Infrastructure',
      'Denver, CO',
      1800000,
      'Regional stormwater detention and conveyance upgrade for Oak Hill corridor.',
      ARRAY['structural_engineer', 'surveyor'],
      'open_bids',
      'active',
      now() + INTERVAL '30 days',
      substr(md5(owner_rec.id::text || '-oakhill'), 1, 12),
      true,
      true,
      6
    )
    RETURNING id INTO proj_oak;

    PERFORM public.seed_demo_project_extras(proj_oak, owner_rec.id, 'property_owner', 7.00);

    UPDATE public.project_chunks SET
      title = '📋 Project overview',
      body = 'Regional stormwater detention and conveyance upgrade for Oak Hill corridor. Includes culvert replacement, bioswales, and 15-acre detention basin. Seeking structural engineer and surveyor.',
      status = 'complete',
      visible_to_guests = true,
      sort_order = 0
    WHERE project_id = proj_oak AND chunk_type = 'overview';

    UPDATE public.project_chunks SET
      title = '💰 Budget & financing',
      body = 'Total budget $1.8M. Municipal bond funding approved. Prevailing wage applies on public portions.',
      status = 'complete',
      visible_to_guests = true,
      sort_order = 1
    WHERE project_id = proj_oak AND chunk_type = 'budget';

    UPDATE public.project_chunks SET
      title = '📅 Timeline',
      body = 'RFQ responses due within 30 days. Design phase Q2 2026 · Construction start Q4 2026.',
      status = 'complete',
      visible_to_guests = true,
      sort_order = 2
    WHERE project_id = proj_oak AND chunk_type = 'timeline';

    INSERT INTO public.post_commissions (
      project_id,
      owner_id,
      total_cents,
      referrer_pct,
      upline_pct,
      platform_pct,
      trigger_event,
      eligibility,
      terms,
      is_active
    ) VALUES (
      proj_oak,
      owner_rec.id,
      80000,
      80.00,
      15.00,
      5.00,
      'contract_signing',
      'any_member',
      'Paid to whoever brings the winning professional on contract signing.',
      true
    );

    INSERT INTO public.guest_responses (
      project_id, responder_name, responder_firm, responder_role, responder_email,
      message, status, source
    ) VALUES (
      proj_oak,
      'Sam Rivera',
      'Rivera Surveying',
      'Surveyor',
      'sam@riverasurvey.com',
      'We have crews available in the Denver metro and can provide topo + boundary within two weeks.',
      'new',
      'brief_link'
    );

    -- One early-stage member bid when another user exists
    SELECT id INTO bidder_rec
    FROM public.users
    WHERE id <> owner_rec.id
    ORDER BY created_at
    LIMIT 1;

    IF bidder_rec.id IS NOT NULL THEN
      INSERT INTO public.bids (
        project_id, bidder_id, amount, proposal, status
      ) VALUES (
        proj_oak,
        bidder_rec.id,
        1750000,
        'Structural peer review and stamped calculations for detention basin retaining walls.',
        'submitted'::bid_status
      );
    END IF;

    RAISE NOTICE 'Seeded collaboration briefs for % (%)', owner_rec.full_name, owner_rec.email;
  END LOOP;

  IF array_length(bidder_ids, 1) < 2 THEN
    RAISE NOTICE 'Only one member exists — guest responses seeded; add a second account and re-run for member bids on the pipeline.';
  END IF;
END $$;

-- Optional: grant Tier 2 so commission features work in the app UI
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'membership_tier'
  ) THEN
    UPDATE public.users
    SET
      membership_tier = 'tier_2',
      tier_2_activated_at = COALESCE(tier_2_activated_at, now()),
      tier_2_expires_at = COALESCE(tier_2_expires_at, now() + INTERVAL '1 year')
    WHERE membership_tier IS DISTINCT FROM 'tier_2';
  END IF;
END $$;

-- Verify
SELECT
  u.email AS owner_email,
  p.title,
  p.share_token,
  p.brief_view_count,
  (SELECT count(*) FROM public.project_chunks c WHERE c.project_id = p.id AND c.status = 'complete') AS chunks,
  (SELECT count(*) FROM public.bids b WHERE b.project_id = p.id) AS bids,
  (SELECT count(*) FROM public.guest_responses g WHERE g.project_id = p.id) AS guest_responses
FROM public.projects p
JOIN public.users u ON u.id = p.owner_id
WHERE p.title IN ('Riverside Commons Phase 2', 'Oak Hill Stormwater System')
ORDER BY u.email, p.title;
