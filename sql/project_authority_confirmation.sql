-- Authority confirmation (Step 4 of post wizard)
-- Run in Supabase SQL Editor after projects table exists.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS authority_type TEXT,
  ADD COLUMN IF NOT EXISTS authority_declared_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS authority_document_path TEXT,
  ADD COLUMN IF NOT EXISTS authority_post_verified BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.projects.authority_type IS
  'property_owner | authorized_representative | developer_gc | investor_sponsor';
COMMENT ON COLUMN public.projects.authority_post_verified IS
  'True when supporting document uploaded at publish time';
