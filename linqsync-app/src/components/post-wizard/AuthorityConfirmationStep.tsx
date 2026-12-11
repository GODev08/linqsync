import { useRef } from 'react';
import { Upload } from 'lucide-react';
import { AUTHORITY_OPTIONS, step4Ready, step4Requirements, type AuthorityType } from '../../lib/postWizard';
import { FEE_AGREEMENT_TEXT } from '../../lib/linqsyncSuccessFee';

type Props = {
  authorityType: AuthorityType | null;
  onAuthorityType: (t: AuthorityType) => void;
  declared: boolean;
  onDeclared: (v: boolean) => void;
  feeAgreementAccepted: boolean;
  onFeeAgreementAccepted: (v: boolean) => void;
  documentName: string | null;
  onDocumentSelect: (file: File | null) => void;
  publishing: boolean;
  onPublish: () => void;
};

function CheckboxRow({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-start gap-3 cursor-pointer select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 text-brand-orange focus:ring-brand-orange"
      />
      <span className="text-sm font-medium text-gray-900 leading-snug">{children}</span>
    </label>
  );
}

export function AuthorityConfirmationStep({
  authorityType,
  onAuthorityType,
  declared,
  onDeclared,
  feeAgreementAccepted,
  onFeeAgreementAccepted,
  documentName,
  onDocumentSelect,
  publishing,
  onPublish,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const requirements = step4Requirements(authorityType, declared, feeAgreementAccepted);
  const ready = step4Ready(authorityType, declared, feeAgreementAccepted, publishing);
  const remaining = requirements.filter((r) => !r.done);

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 leading-relaxed">
        LinqSync requires all project posters to confirm they have authority to solicit bids,
        invite professionals, and offer commissions on this project.{' '}
        <strong className="text-gray-900">Publishing is free</strong> — no payment card or Stripe
        charge is required.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {AUTHORITY_OPTIONS.map((opt) => {
          const on = authorityType === opt.type;
          return (
            <button
              key={opt.type}
              type="button"
              onClick={() => onAuthorityType(opt.type)}
              className={`text-left rounded-xl border p-3 transition-colors ${
                on
                  ? 'border-brand-orange bg-orange-50'
                  : 'border-gray-200 bg-stone-50 hover:border-brand-orange'
              }`}
            >
              <div className="text-2xl mb-1">{opt.icon}</div>
              <div className={`text-sm font-semibold ${on ? 'text-brand-orange' : 'text-gray-900'}`}>
                {opt.label}
              </div>
              <div className="text-xs text-gray-500 mt-0.5 leading-snug">{opt.sub}</div>
            </button>
          );
        })}
      </div>

      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
          Supporting document{' '}
          <span className="normal-case font-normal text-emerald-700">(optional — adds Verified badge)</span>
        </div>
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
          onChange={(e) => onDocumentSelect(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className={`w-full rounded-xl border border-dashed p-4 text-center transition-colors ${
            documentName
              ? 'border-emerald-500 bg-emerald-50'
              : 'border-gray-200 bg-stone-50 hover:border-brand-orange hover:bg-orange-50'
          }`}
        >
          <Upload size={20} className="mx-auto text-gray-400 mb-1" />
          <div className="text-sm font-semibold text-gray-900">
            {documentName ? `✓ ${documentName}` : '📎 Upload supporting document'}
          </div>
        </button>
      </div>

      <div className="rounded-xl border border-gray-200 bg-stone-50 p-4">
        <p className="text-sm text-gray-600 italic leading-relaxed mb-3">
          I confirm that I have the legal authority to post this project on LinqSync, to invite
          professionals to bid or collaborate, and to offer the referral commission stated in this
          brief. I understand that{' '}
          <strong className="not-italic text-gray-900">
            false declarations may result in account suspension
          </strong>
          .
        </p>
        <CheckboxRow checked={declared} onChange={onDeclared}>
          I confirm the above declaration is true and accurate
        </CheckboxRow>
      </div>

      <div className="rounded-xl border border-orange-200 bg-orange-50/50 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-600 mb-2">
          LinqSync success fee agreement
        </p>
        <p className="text-sm text-gray-700 leading-relaxed mb-3">{FEE_AGREEMENT_TEXT}</p>
        <CheckboxRow checked={feeAgreementAccepted} onChange={onFeeAgreementAccepted}>
          I agree to the success fee terms above
        </CheckboxRow>
      </div>

      {!ready && remaining.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-semibold mb-1">To enable publish, complete:</p>
          <ul className="list-disc list-inside space-y-0.5">
            {remaining.map((r) => (
              <li key={r.id}>{r.label}</li>
            ))}
          </ul>
        </div>
      )}

      <button
        type="button"
        disabled={!ready}
        onClick={onPublish}
        className={`w-full rounded-xl py-3.5 text-base font-bold flex items-center justify-center gap-2 transition-colors ${
          ready
            ? 'bg-brand-orange hover:bg-brand-orange-dark text-white'
            : 'bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed'
        }`}
      >
        {publishing ? 'Publishing…' : 'Publish brief — free ↗'}
      </button>
      <p className="text-center text-xs text-gray-500">
        No card on file required. Tier 2 is only needed to attach referral commissions.
      </p>
    </div>
  );
}
