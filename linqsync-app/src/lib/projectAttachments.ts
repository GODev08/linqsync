import { supabase } from './supabase';
import { setupError } from './setupError';

export const PROJECT_ATTACHMENTS_BUCKET = 'project-attachments';
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.heic',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.csv',
  '.txt',
  '.zip',
  '.dwg',
  '.dxf',
  '.rvt',
  '.ifc',
]);

export function attachmentExtension(file: File): string {
  const dot = file.name.lastIndexOf('.');
  return dot >= 0 ? file.name.slice(dot).toLowerCase() : '';
}

export function isAllowedProjectAttachment(file: File): boolean {
  return ALLOWED_EXTENSIONS.has(attachmentExtension(file));
}

export function sanitizeAttachmentFilename(name: string): string {
  const base = name.replace(/[/\\?%*:|"<>]/g, '_').trim() || 'file';
  return base.slice(0, 180);
}

export function buildAttachmentStoragePath(
  authId: string,
  file: File,
  folder: 'posts' | 'authority' = 'posts',
): string {
  const safeName = sanitizeAttachmentFilename(file.name);
  return `${authId}/${folder}/${Date.now()}-${safeName}`;
}

export async function resolveUploadAuthId(fallbackAuthId?: string | null): Promise<string | null> {
  if (fallbackAuthId?.trim()) return fallbackAuthId.trim();
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

export async function uploadProjectAttachment(
  file: File,
  authId?: string | null,
  folder: 'posts' | 'authority' = 'posts',
): Promise<{ path: string } | { error: string }> {
  if (!isAllowedProjectAttachment(file)) {
    return {
      error:
        'File type not supported. Use PDF, images, Word/Excel, DWG/DXF, ZIP, or text files.',
    };
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return { error: `${file.name} exceeds the 25 MB limit.` };
  }

  const resolvedAuthId = await resolveUploadAuthId(authId);
  if (!resolvedAuthId) {
    return { error: 'Sign in again to upload files.' };
  }

  const path = buildAttachmentStoragePath(resolvedAuthId, file, folder);
  const { error } = await supabase.storage.from(PROJECT_ATTACHMENTS_BUCKET).upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type || undefined,
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes('bucket') && msg.includes('not found')) {
      return {
        error: setupError(
          'File uploads are not available right now. Please try again later.',
          'Storage bucket project-attachments is missing — run sql/project_attachments_storage.sql',
        ),
      };
    }
    if (msg.includes('row-level security') || msg.includes('policy')) {
      return {
        error: setupError(
          'This upload was not allowed. Please sign in again and retry.',
          'Storage policy blocked the upload — check the policies in sql/project_attachments_storage.sql',
        ),
      };
    }
    return { error: error.message };
  }

  return { path };
}

export async function removeProjectAttachment(path: string): Promise<void> {
  await supabase.storage.from(PROJECT_ATTACHMENTS_BUCKET).remove([path]);
}

export async function createProjectAttachmentSignedUrl(
  path: string,
  expiresInSeconds = 3600,
): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(PROJECT_ATTACHMENTS_BUCKET)
    .createSignedUrl(path, expiresInSeconds);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function createProjectAttachmentSignedUrls(
  paths: string[],
  expiresInSeconds = 3600,
): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  const entries = await Promise.all(
    unique.map(async (path) => {
      const url = await createProjectAttachmentSignedUrl(path, expiresInSeconds);
      return url ? ([path, url] as const) : null;
    }),
  );
  return Object.fromEntries(entries.filter((e): e is [string, string] => e != null));
}

export function attachmentDisplayName(path: string): string {
  const leaf = path.split('/').pop() ?? path;
  const dash = leaf.indexOf('-');
  return dash >= 0 ? leaf.slice(dash + 1) : leaf;
}

/** Paths for the documents chunk, falling back to project-level attachments. */
export function documentsChunkAttachmentPaths(
  chunkType: string,
  chunkAttachments: string[] | null | undefined,
  projectAttachments: string[] | null | undefined,
): string[] {
  if (chunkType !== 'documents') return [];
  if (chunkAttachments?.length) return chunkAttachments;
  return projectAttachments ?? [];
}
