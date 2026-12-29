import { useState } from 'react';
import { Modal } from '../ui/Modal';

type Props = {
  title: string;
  label: string;
  submitLabel: string;
  onClose: () => void;
  /** Resolves to true when the dialog can close. */
  onSubmit: (text: string) => Promise<boolean>;
};

/** Asks for a short explanation before rejecting or disputing a claim. */
export function ReasonModal({ title, label, submitLabel, onClose, onSubmit }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await onSubmit(text.trim())) onClose();
    else setBusy(false);
  };

  return (
    <Modal open onClose={onClose} title={title} size="md">
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <label className="block">
          <span className="label">{label}</span>
          <textarea
            className="input min-h-[110px]"
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            required
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy || !text.trim()}>
            {busy ? 'Sending…' : submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
