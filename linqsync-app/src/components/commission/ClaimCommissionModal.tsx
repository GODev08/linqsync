import { useState } from 'react';
import toast from 'react-hot-toast';
import { Modal } from '../ui/Modal';
import { USER_ROLES } from '../../lib/constants';
import { formatUsdFromCents } from '../../lib/commission';
import { submitClaim } from '../../lib/claims';

type Props = {
  projectId: string;
  projectTitle: string;
  commissionCents: number;
  onClose: () => void;
  onSubmitted: () => void;
};

export function ClaimCommissionModal({ projectId, projectTitle, commissionCents, onClose, onSubmitted }: Props) {
  const [form, setForm] = useState({ name: '', email: '', role: 'general_contractor', notes: '' });
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const result = await submitClaim({ projectId, ...form });
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error, { duration: 7000 });
      return;
    }
    toast.success('Claim sent to the project owner');
    onSubmitted();
  };

  return (
    <Modal open onClose={onClose} title="Claim your referral commission" size="md">
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <p className="text-sm text-gray-600">
          Who did you refer to <strong>{projectTitle}</strong>? The owner checks your claim. If they approve it and pay,
          you earn <strong>{formatUsdFromCents(commissionCents)}</strong>.
        </p>
        <label className="block">
          <span className="label">Name</span>
          <input className="input" maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        </label>
        <label className="block">
          <span className="label">Email</span>
          <input type="email" className="input" maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        </label>
        <label className="block">
          <span className="label">Role</span>
          <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            {USER_ROLES.map((r) => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">How did you introduce them? <span className="text-gray-400">(optional)</span></span>
          <textarea className="input min-h-[80px]" maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send claim'}</button>
        </div>
      </form>
    </Modal>
  );
}
