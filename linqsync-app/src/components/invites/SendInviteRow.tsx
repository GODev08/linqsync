import type { FormEvent } from 'react';
import { Send } from 'lucide-react';
import { USER_ROLES } from '../../lib/constants';
import { PHONE_INPUT_HINT } from '../../lib/international';
import { getRoleLabel } from '../../lib/utils';

type SendInviteRowProps = {
  contact: string;
  role: string;
  onContactChange: (value: string) => void;
  onRoleChange: (value: string) => void;
  onSend: () => void;
  sending?: boolean;
  /** Blocks only the Send button (e.g. no project selected yet) */
  sendDisabled?: boolean;
  /** Shown inside builder card header */
  embedded?: boolean;
  /** Narrow sidebar: email on top, role + button on one row */
  compact?: boolean;
};

export function SendInviteRow({
  contact,
  role,
  onContactChange,
  onRoleChange,
  onSend,
  sending = false,
  sendDisabled = false,
  embedded = false,
  compact = false,
}: SendInviteRowProps) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!sendDisabled && !sending) onSend();
  };

  const contactField = (
    <div className={compact ? 'min-w-0' : 'min-w-0 sm:col-span-1'}>
      <label className="label sr-only">Email or phone</label>
      <input
        type="text"
        className="input w-full"
        placeholder="name@company.com or +44 7700 900123"
        value={contact}
        onChange={(e) => onContactChange(e.target.value)}
        disabled={sending}
        autoComplete="email tel"
        inputMode="email"
      />
    </div>
  );

  const roleField = (
    <div className={compact ? 'min-w-0 flex-1' : 'min-w-0 sm:col-span-1'}>
      <label className="label sr-only">Role</label>
      <select
        className="input w-full"
        value={role}
        onChange={(e) => onRoleChange(e.target.value)}
        disabled={sending}
        required
      >
        <option value="">Select role…</option>
        {USER_ROLES.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
    </div>
  );

  const sendButton = (
    <button
      type="submit"
      className={`btn bg-slate-900 hover:bg-slate-800 text-white shrink-0 disabled:opacity-50 ${
        compact ? 'px-4 py-2.5 whitespace-nowrap' : 'px-5 py-2.5 w-full sm:w-auto'
      }`}
      disabled={sendDisabled || sending || !role}
    >
      {sending ? 'Sending…' : (
        <>
          <Send size={16} className="inline mr-1.5 -mt-0.5" />
          Send invite
        </>
      )}
    </button>
  );

  const fields = compact ? (
    <div className="space-y-2">
      {contactField}
      <div className="flex gap-2 items-stretch">
        {roleField}
        {sendButton}
      </div>
    </div>
  ) : (
    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(9rem,11rem)_auto] gap-2 sm:gap-3 sm:items-end">
      {contactField}
      {roleField}
      {sendButton}
    </div>
  );

  if (embedded) {
    return (
      <form onSubmit={handleSubmit}>
        {fields}
        <p className="text-xs text-gray-500 mt-2 hidden sm:block">
          {PHONE_INPUT_HINT}
        </p>
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="card card-body shadow-sm">
      <p className="text-sm font-semibold text-gray-900 mb-3">Send a new invite</p>
      {fields}
      <p className="text-xs text-gray-500 mt-2 hidden sm:block">{PHONE_INPUT_HINT}</p>
    </form>
  );
}

/** Display role from enum value or free text */
export function formatInvitedRole(role: string): string {
  return getRoleLabel(role) !== role ? getRoleLabel(role) : role;
}
