-- Partnership opt-in on project briefs (Step 1 post flow)
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS open_to_linqsync_partnership BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_projects_linqsync_partnership
  ON public.projects (open_to_linqsync_partnership)
  WHERE open_to_linqsync_partnership = true;
