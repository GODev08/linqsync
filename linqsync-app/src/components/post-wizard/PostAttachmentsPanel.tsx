import { useCallback, useState } from 'react';
import { useDropzone, type FileRejection } from 'react-dropzone';
import { Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  attachmentDisplayName,
  isAllowedProjectAttachment,
  MAX_ATTACHMENT_BYTES,
  removeProjectAttachment,
  uploadProjectAttachment,
} from '../../lib/projectAttachments';

type Props = {
  authId: string | null | undefined;
  paths: string[];
  onPathsChange: (paths: string[]) => void;
  /** Nested inside Documents & drawings section (no outer card). */
  embedded?: boolean;
};

function rejectionMessage(rejections: FileRejection[]): string {
  const first = rejections[0];
  if (!first) return 'Could not add that file.';
  if (first.errors.some((e) => e.code === 'file-too-large')) {
    return `${first.file.name} exceeds the 25 MB limit.`;
  }
  if (first.errors.some((e) => e.code === 'file-invalid-type')) {
    return `${first.file.name}: use PDF, images, Word/Excel, DWG/DXF, ZIP, or text files.`;
  }
  return first.errors[0]?.message ?? 'Could not add that file.';
}

export function PostAttachmentsPanel({ authId, paths, onPathsChange, embedded = false }: Props) {
  const [uploading, setUploading] = useState(false);

  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      setUploading(true);
      const added: string[] = [];
      for (const file of files) {
        const result = await uploadProjectAttachment(file, authId);
        if ('error' in result) {
          toast.error(`${file.name}: ${result.error}`, { duration: 8000 });
        } else {
          added.push(result.path);
        }
      }
      if (added.length) {
        onPathsChange([...paths, ...added]);
        toast.success(
          added.length === 1 ? 'Document attached.' : `${added.length} documents attached.`,
        );
      }
      setUploading(false);
    },
    [authId, onPathsChange, paths],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    maxSize: MAX_ATTACHMENT_BYTES,
    disabled: uploading || !authId,
    onDrop: (accepted) => {
      void uploadFiles(accepted);
    },
    onDropRejected: (rejections) => {
      toast.error(rejectionMessage(rejections));
    },
    validator: (file) => {
      if (!isAllowedProjectAttachment(file)) {
        return {
          code: 'file-invalid-type',
          message: 'File type not supported',
        };
      }
      return null;
    },
  });

  const handleRemove = (path: string) => {
    void removeProjectAttachment(path);
    onPathsChange(paths.filter((p) => p !== path));
  };

  return (
    <div className={embedded ? 'space-y-3' : 'card card-body'}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          {!embedded && <h3 className="font-semibold text-gray-900">Project documents</h3>}
          <p className={`text-xs text-gray-500 ${embedded ? '' : 'mt-0.5'}`}>
            {embedded
              ? 'Attach drawings, specs, photos, and other project files (up to 25 MB each).'
              : 'Drawings, specs, photos, PDFs — up to 25 MB each'}
          </p>
        </div>
        {paths.length > 0 && !embedded && (
          <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-1 rounded-full shrink-0">
            {paths.length} attached
          </span>
        )}
      </div>

      <div
        {...getRootProps()}
        className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
          uploading || !authId
            ? 'opacity-60 cursor-not-allowed border-gray-200'
            : isDragActive
              ? 'border-brand-orange bg-orange-50'
              : 'border-gray-200 hover:border-gray-300'
        }`}
      >
        <input {...getInputProps()} />
        <Upload size={22} className="mx-auto text-gray-400 mb-2" />
        <p className="text-sm text-gray-600">
          {uploading
            ? 'Uploading…'
            : isDragActive
              ? 'Drop files here…'
              : 'Drag & drop or click to attach documents'}
        </p>
        <p className="text-[11px] text-gray-400 mt-1">
          PDF, PNG, JPG, DOCX, XLSX, DWG, ZIP, and more
        </p>
      </div>

      {paths.length > 0 && (
        <ul className="space-y-2 mt-3">
          {paths.map((path) => (
            <li
              key={path}
              className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2"
            >
              <span className="text-sm text-gray-700 truncate">{attachmentDisplayName(path)}</span>
              <button
                type="button"
                onClick={() => handleRemove(path)}
                className="text-gray-400 hover:text-error-500 ml-2 shrink-0"
                aria-label={`Remove ${attachmentDisplayName(path)}`}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
