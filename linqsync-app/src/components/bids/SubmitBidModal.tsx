import { useState } from 'react';
import { Modal } from '../ui/Modal';
import { submitBid } from '../../lib/bids';
import toast from 'react-hot-toast';

type Props = {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectTitle: string;
  shareToken: string | null;
  bidderId: string;
  onSubmitted?: () => void;
};

export function SubmitBidModal({
  open,
  onClose,
  projectId,
  projectTitle,
  shareToken,
  bidderId,
  onSubmitted,
}: Props) {
  const [amount, setAmount] = useState('');
  const [proposal, setProposal] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const result = await submitBid({
      projectId,
      bidderId,
      shareToken,
      amount: amount ? parseFloat(amount) : null,
      proposal,
    });
    setSaving(false);

    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    toast.success('Bid submitted!');
    setAmount('');
    setProposal('');
    onClose();
    onSubmitted?.();
  };

  return (
    <Modal open={open} onClose={onClose} title={`Submit bid — ${projectTitle}`} size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="form-group">
          <label className="label">Bid amount</label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">$</span>
            <input
              type="number"
              min={0}
              step="0.01"
              className="input pl-7"
              placeholder="250000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <p className="text-xs text-gray-500 mt-1">Optional — leave blank if quoting in your proposal only.</p>
        </div>
        <div className="form-group">
          <label className="label">Proposal *</label>
          <textarea
            className="input min-h-[140px]"
            placeholder="Approach, qualifications, timeline, and relevant experience…"
            value={proposal}
            onChange={(e) => setProposal(e.target.value)}
            required
          />
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? 'Submitting…' : 'Submit bid'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
