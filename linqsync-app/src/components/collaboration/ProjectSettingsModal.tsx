import { useState } from 'react';
import toast from 'react-hot-toast';
import { Modal } from '../ui/Modal';
import type { ProjectVisibility } from '../../types/database';
import {
  VISIBILITY_OPTIONS,
  updateProjectVisibility,
  type EditableVisibility,
} from '../../lib/projectSettings';

type Props = {
  projectId: string;
  visibility: ProjectVisibility;
  hasBids: boolean;
  onClose: () => void;
  onSaved: (visibility: EditableVisibility) => void;
};

/** Mount only while open, so the choice always starts from the saved value. */
export function ProjectSettingsModal({ projectId, visibility, hasBids, onClose, onSaved }: Props) {
  const current: EditableVisibility = visibility === 'open_bids' ? 'open_bids' : 'invite_only';
  const [choice, setChoice] = useState<EditableVisibility>(current);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const result = await updateProjectVisibility(projectId, choice);
    setSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(choice === 'open_bids' ? 'Brief is open for bids' : 'Brief is invite only');
    onSaved(choice);
  };

  return (
    <Modal open onClose={onClose} title="Project settings" size="md">
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-gray-900 mb-1">Who can find and bid on this brief</legend>
        {VISIBILITY_OPTIONS.map((opt) => (
          <label
            key={opt.value}
            className={`flex gap-3 rounded-xl border p-4 cursor-pointer ${
              choice === opt.value ? 'border-brand-orange bg-orange-50' : 'border-gray-200 bg-white'
            }`}
          >
            <input
              type="radio"
              name="visibility"
              value={opt.value}
              checked={choice === opt.value}
              onChange={() => setChoice(opt.value)}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-semibold text-gray-900">{opt.label}</span>
              <span className="block text-xs text-gray-500 mt-0.5">{opt.description}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <p className="text-xs text-gray-500 mt-3">
        Your share link works in both modes.
        {hasBids && choice === 'invite_only' && ' Bids you already received stay in your pipeline.'}
      </p>

      <div className="flex justify-end gap-2 mt-5">
        <button type="button" onClick={onClose} className="btn-secondary" disabled={saving}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void save()}
          className="btn-primary"
          disabled={saving || choice === current}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Modal>
  );
}
