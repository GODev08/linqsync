-- Allow brief visitors to submit guest_responses (anon + logged-in).
-- Run once in Supabase SQL Editor after 05_chunks_and_guest_responses.sql.
-- Production should prefer an Edge Function with rate limits; this unblocks direct client inserts.

DROP POLICY IF EXISTS "responses_guest_insert" ON public.guest_responses;

CREATE POLICY "responses_guest_insert"
  ON public.guest_responses FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id = project_id
        AND p.share_token IS NOT NULL
        AND COALESCE(p.share_enabled, true) = true
    )
  );
