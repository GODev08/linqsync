import { CommissionPreview } from '../commission/CommissionPreview';
import type { CommissionSplit } from '../../lib/commission';
import type { ProjectDetailsForm } from '../../lib/postWizard';
import { useCommissionAccess } from '../../hooks/useCommissionAccess';
import { useHasCardOnFile } from '../../hooks/useHasCardOnFile';
import { TIER_2_ANNUAL_LABEL } from '../../lib/tier';
import { CommissionRequirementsBanner } from './CommissionRequirementsBanner';

export function CommissionStep({
  commission,
  onCommissionChange,
  form,
  onFormChange,
  includeCommission,
  onIncludeCommissionChange,
  linqsyncFeePct,
  onLinqsyncFeePctChange,
  useSuggestedFee,
  onUseSuggestedFeeChange,
}: {
  commission: CommissionSplit;
  onCommissionChange: (c: CommissionSplit) => void;
  form: ProjectDetailsForm;
  onFormChange: (patch: Partial<ProjectDetailsForm>) => void;
  includeCommission: boolean;
  onIncludeCommissionChange: (v: boolean) => void;
  linqsyncFeePct: number | null;
  onLinqsyncFeePctChange: (pct: number | null) => void;
  useSuggestedFee: boolean;
  onUseSuggestedFeeChange: (v: boolean) => void;
}) {
  const hasTier2 = useCommissionAccess();
  const hasCard = useHasCardOnFile();
  const commissionReady = hasTier2 && hasCard;

  return (
    <div className="space-y-5">
      <label className="flex items-start gap-3 cursor-pointer rounded-xl border border-gray-200 bg-stone-50 p-4">
        <input
          type="checkbox"
          checked={includeCommission}
          onChange={(e) => onIncludeCommissionChange(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 text-brand-orange focus:ring-brand-orange"
        />
        <span>
          <span className="text-sm font-semibold text-gray-900 block">
            Attach a referral commission to this brief
          </span>
          <span className="text-xs text-gray-500">
            Requires Tier 2 ({TIER_2_ANNUAL_LABEL}) and a card on file for commission payouts.
          </span>
        </span>
      </label>

      {includeCommission && !commissionReady && <CommissionRequirementsBanner />}

      {includeCommission && commissionReady && (
        <>
          <CommissionPreview
            split={commission}
            onChange={onCommissionChange}
            linqsyncFeePct={linqsyncFeePct}
            onLinqsyncFeePctChange={onLinqsyncFeePctChange}
            useSuggestedFee={useSuggestedFee}
            onUseSuggestedFeeChange={onUseSuggestedFeeChange}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="form-group">
              <label className="label">Commission trigger</label>
              <select
                className="input"
                value={form.commission_trigger}
                onChange={(e) => onFormChange({ commission_trigger: e.target.value })}
              >
                <option value="contract_signing">On contract signing</option>
                <option value="invoice_paid">On first invoice</option>
                <option value="loan_closing">On loan closing</option>
              </select>
            </div>
            <div className="form-group">
              <label className="label">Who can earn this?</label>
              <select
                className="input"
                value={form.commission_audience}
                onChange={(e) => onFormChange({ commission_audience: e.target.value })}
              >
                <option value="member">Any LinqSync member</option>
                <option value="connections">My connections</option>
                <option value="invite_only">Invite-only</option>
              </select>
            </div>
          </div>
        </>
      )}

      {!includeCommission && (
        <p className="text-sm text-gray-500">
          You can publish this brief for free without a commission. Add one later from the
          collaboration room if you activate Tier 2.
        </p>
      )}
    </div>
  );
}
