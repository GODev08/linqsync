-- Supabase Storage for project brief attachments (post flow + published projects)
-- Run once in SQL Editor after enabling Storage.

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('project-attachments', 'project-attachments', false, 26214400)
ON CONFLICT (id) DO UPDATE
SET file_size_limit = EXCLUDED.file_size_limit;

ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "project_attachments_owner_insert" ON storage.objects;
CREATE POLICY "project_attachments_owner_insert"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'project-attachments'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "project_attachments_owner_select" ON storage.objects;
CREATE POLICY "project_attachments_owner_select"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'project-attachments'
  AND (
    (storage.foldername(name))[1] = auth.uid()::text
    OR EXISTS (
      SELECT 1
      FROM public.projects p
      INNER JOIN public.users owner_u ON owner_u.id = p.owner_id
      INNER JOIN public.project_members pm ON pm.project_id = p.id
      INNER JOIN public.users member_u ON member_u.id = pm.user_id
      WHERE member_u.auth_id = auth.uid()
        AND pm.status = 'accepted'
        AND owner_u.auth_id::text = (storage.foldername(name))[1]
        AND p.attachments IS NOT NULL
        AND name = ANY(p.attachments)
    )
  )
);

DROP POLICY IF EXISTS "project_attachments_owner_delete" ON storage.objects;
CREATE POLICY "project_attachments_owner_delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'project-attachments'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "project_attachments_owner_update" ON storage.objects;
CREATE POLICY "project_attachments_owner_update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'project-attachments'
  AND (storage.foldername(name))[1] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'project-attachments'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- Guests with a shared brief link can download files on public documents chunks
DROP POLICY IF EXISTS "project_attachments_guest_brief_read" ON storage.objects;
CREATE POLICY "project_attachments_guest_brief_read"
ON storage.objects
FOR SELECT
TO anon, authenticated
USING (
  bucket_id = 'project-attachments'
  AND (
    EXISTS (
      SELECT 1
      FROM public.projects p
      INNER JOIN public.users owner_u ON owner_u.id = p.owner_id
      INNER JOIN public.project_chunks pc ON pc.project_id = p.id
      WHERE p.share_enabled = true
        AND pc.chunk_type = 'documents'
        AND pc.status = 'complete'
        AND pc.visible_to_guests = true
        AND pc.attachments IS NOT NULL
        AND name = ANY(pc.attachments)
        AND owner_u.auth_id::text = (storage.foldername(name))[1]
    )
    OR EXISTS (
      SELECT 1
      FROM public.projects p
      INNER JOIN public.users owner_u ON owner_u.id = p.owner_id
      WHERE p.share_enabled = true
        AND p.attachments IS NOT NULL
        AND name = ANY(p.attachments)
        AND owner_u.auth_id::text = (storage.foldername(name))[1]
    )
  )
);
