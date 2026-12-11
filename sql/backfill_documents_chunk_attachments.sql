-- Backfill documents chunk with project attachments (for briefs published before chunk attachments fix)
UPDATE public.project_chunks pc
SET
  attachments = p.attachments,
  status = 'complete'
FROM public.projects p
WHERE pc.project_id = p.id
  AND pc.chunk_type = 'documents'
  AND p.attachments IS NOT NULL
  AND cardinality(p.attachments) > 0
  AND (pc.attachments IS NULL OR cardinality(pc.attachments) = 0);
