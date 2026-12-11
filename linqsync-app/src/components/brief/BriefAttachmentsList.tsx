import { useEffect, useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import {
  attachmentDisplayName,
  createProjectAttachmentSignedUrls,
} from '../../lib/projectAttachments';

type Props = {
  paths: string[];
  className?: string;
};

export function BriefAttachmentsList({ paths, className = '' }: Props) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!paths.length) {
      setUrls({});
      return;
    }
    let cancelled = false;
    setLoading(true);
    void createProjectAttachmentSignedUrls(paths).then((signed) => {
      if (!cancelled) {
        setUrls(signed);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [paths.join('|')]);

  if (!paths.length) return null;

  return (
    <div className={`space-y-2 ${className}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
        Attached documents
      </p>
      {loading && paths.some((p) => !urls[p]) && (
        <p className="text-xs text-gray-400 flex items-center gap-1.5">
          <Loader2 size={12} className="animate-spin" />
          Preparing downloads…
        </p>
      )}
      <ul className="space-y-1.5">
        {paths.map((path) => {
          const href = urls[path];
          const label = attachmentDisplayName(path);
          return (
            <li key={path}>
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-medium text-brand-orange hover:underline"
                >
                  <FileText size={14} className="shrink-0" />
                  <span className="truncate">{label}</span>
                </a>
              ) : (
                <span className="inline-flex items-center gap-2 text-sm text-gray-600">
                  <FileText size={14} className="shrink-0 text-gray-400" />
                  <span className="truncate">{label}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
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
