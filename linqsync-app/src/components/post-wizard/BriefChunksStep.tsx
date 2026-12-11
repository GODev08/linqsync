import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import type { BriefChunkDraft } from '../../lib/postWizard';
import { PostAttachmentsPanel } from './PostAttachmentsPanel';

export function BriefChunksStep({
  chunks,
  onChange,
  authId,
  attachmentPaths,
  onAttachmentPathsChange,
}: {
  chunks: BriefChunkDraft[];
  onChange: (chunks: BriefChunkDraft[]) => void;
  authId?: string | null;
  attachmentPaths: string[];
  onAttachmentPathsChange: (paths: string[]) => void;
}) {
  const documentsIndex = chunks.findIndex((c) => c.chunk_type === 'documents');
  const [openIndex, setOpenIndex] = useState(() =>
    attachmentPaths.length > 0 && documentsIndex >= 0 ? documentsIndex : 0,
  );

  const updateChunk = (index: number, patch: Partial<BriefChunkDraft>) => {
    onChange(chunks.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">
        Build your guest brief section by section. At minimum, complete the project overview.
      </p>
      {chunks.map((chunk, index) => {
        const open = openIndex === index;
        const isDocuments = chunk.chunk_type === 'documents';
        const filled =
          !!chunk.body.trim() || (isDocuments && attachmentPaths.length > 0);
        return (
          <div
            key={chunk.chunk_type}
            className="border border-gray-200 rounded-xl overflow-hidden"
          >
            <button
              type="button"
              className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 hover:bg-gray-100 text-left"
              onClick={() => setOpenIndex(open ? -1 : index)}
            >
              <span className="font-medium text-gray-900 text-sm flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full ${filled ? 'bg-emerald-500' : 'bg-gray-300'}`}
                  aria-hidden
                />
                {chunk.title}
                {isDocuments && attachmentPaths.length > 0 && (
                  <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                    {attachmentPaths.length} file{attachmentPaths.length === 1 ? '' : 's'}
                  </span>
                )}
              </span>
              {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
            {open && (
              <div className="p-4 border-t border-gray-200 space-y-4">
                {isDocuments ? (
                  <>
                    <PostAttachmentsPanel
                      embedded
                      authId={authId}
                      paths={attachmentPaths}
                      onPathsChange={onAttachmentPathsChange}
                    />
                    <div>
                      <label className="label text-xs text-gray-500">
                        Notes for guests (optional)
                      </label>
                      <textarea
                        className="input min-h-[100px] mt-1"
                        placeholder="Describe what you attached — e.g. floor plans, spec sheets, site photos…"
                        value={chunk.body}
                        onChange={(e) => updateChunk(index, { body: e.target.value })}
                      />
                    </div>
                  </>
                ) : (
                  <textarea
                    className="input min-h-[120px]"
                    placeholder={`Content for ${chunk.title.toLowerCase()}…`}
                    value={chunk.body}
                    onChange={(e) => updateChunk(index, { body: e.target.value })}
                  />
                )}
                <label className="flex items-center gap-2 text-sm text-gray-600">
                  <input
                    type="checkbox"
                    checked={chunk.visible_to_guests}
                    onChange={(e) =>
                      updateChunk(index, { visible_to_guests: e.target.checked })
                    }
                    className="rounded border-gray-300 text-brand-orange focus:ring-brand-orange"
                  />
                  Visible on guest brief link
                </label>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
