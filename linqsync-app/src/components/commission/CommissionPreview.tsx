import { useEffect, useMemo } from 'react';
import { calcCommission, formatUsdFromCents, type CommissionSplit } from '../../lib/commission';
import {
  defaultSuggestedFeePct,
  SUCCESS_FEE_BANDS,
  successFeeBandForCommission,
  suggestedFeeRangeLabel,
} from '../../lib/linqsyncSuccessFee';

type Props = {
  split: CommissionSplit;
  onChange: (split: CommissionSplit) => void;
  linqsyncFeePct: number | null;
  onLinqsyncFeePctChange: (pct: number | null) => void;
  useSuggestedFee: boolean;
  onUseSuggestedFeeChange: (v: boolean) => void;
};

export function CommissionPreview({
  split,
  onChange,
  linqsyncFeePct,
  onLinqsyncFeePctChange,
  useSuggestedFee,
  onUseSuggestedFeeChange,
}: Props) {
  const c = useMemo(() => calcCommission(split), [split]);
  const band = useMemo(() => successFeeBandForCommission(split.totalCents), [split.totalCents]);
  const suggested = useMemo(() => defaultSuggestedFeePct(split.totalCents), [split.totalCents]);

  useEffect(() => {
    if (!useSuggestedFee) return;
    onLinqsyncFeePctChange(band.contactRequired ? null : suggested);
  }, [useSuggestedFee, suggested, band.contactRequired, band.id, onLinqsyncFeePctChange]);

  const totalDollars = split.totalCents / 100;
  const setTotal = (v: number) => onChange({ ...split, totalCents: Math.round(Math.max(0, v) * 100) });
  const setReferrer = (v: number) => onChange({ ...split, referrerPct: v });
  const setUpline = (v: number) => onChange({ ...split, uplinePct: v });

  const linqsyncFeeDollars =
    linqsyncFeePct != null ? Math.floor((c.total * linqsyncFeePct) / 100) : null;

  return (
    <div className="bg-linq-cream rounded-xl border border-gray-200 p-5 space-y-5">
      <p className="text-sm text-gray-600">
        Set the referral commission for members who bring the winning professional. LinqSync&apos;s
        success fee (below) applies when a platform-introduced hire closes.
      </p>

      <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
        <span className="inline-block w-2 h-2 rounded-full bg-brand-orange" />
        Referral commission — live preview
      </div>

      <div className="space-y-3">
        <CommissionRow
          label="Total commission (USD)"
          value={totalDollars || ''}
          suffix="$"
          onChange={(n) => setTotal(n)}
        />
        <CommissionRow label="Referrer gets" value={split.referrerPct} suffix="%" onChange={setReferrer} />
        <CommissionRow label="Their recruiter gets" value={split.uplinePct} suffix="%" onChange={setUpline} />
        <CommissionRow label="LinqSync platform fee" value={split.platformPct} suffix="%" disabled />
      </div>

      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        <div className="px-4 py-2 text-[11px] tracking-widest text-gray-500 uppercase bg-gray-50">
          Referral breakdown
        </div>
        <div className="px-4 py-3 text-sm text-gray-600 space-y-1">
          <BreakdownRow label="Referrer receives" amount={formatUsdFromCents(c.referrer)} highlight />
          <BreakdownRow label="Their recruiter receives, if they have one" amount={formatUsdFromCents(c.upline)} highlight />
          <BreakdownRow label="LinqSync platform fee (min 5%)" amount={formatUsdFromCents(c.platform)} />
          <div className="pt-2 mt-2 border-t border-gray-200 flex items-center justify-between">
            <span className="font-semibold text-gray-700">The most you will pay</span>
            <span className="font-bold text-gray-900">{formatUsdFromCents(c.total)}</span>
          </div>
          {c.upline > 0 && (
            <p className="text-xs text-gray-500 pt-1">
              If nobody recruited the referrer to LinqSync, you pay {formatUsdFromCents(c.total - c.upline)}.
            </p>
          )}
        </div>
      </div>

      <div className="bg-white rounded-lg border border-orange-200/60 overflow-hidden">
        <div className="px-4 py-2 text-[11px] tracking-widest text-gray-500 uppercase bg-orange-50">
          LinqSync success fee (on platform-introduced hires)
        </div>
        <div className="px-4 py-4 space-y-4">
          <div className="rounded-lg border border-gray-200 overflow-hidden text-xs">
            <div className="grid grid-cols-2 bg-gray-50 px-3 py-2 font-semibold text-gray-600">
              <span>Commission amount</span>
              <span>Suggested LinqSync fee</span>
            </div>
            {SUCCESS_FEE_BANDS.map((row) => {
              const active = row.id === band.id;
              return (
                <div
                  key={row.id}
                  className={`grid grid-cols-2 px-3 py-2 border-t border-gray-100 ${
                    active ? 'bg-orange-50 font-semibold text-gray-900' : 'text-gray-600'
                  }`}
                >
                  <span>{row.commissionRangeLabel}</span>
                  <span>{row.contactRequired ? 'Contact LinqSync to negotiate' : row.feeRangeLabel}</span>
                </div>
              );
            })}
          </div>

          <p className="text-sm text-gray-600">
            Your commission ({formatUsdFromCents(c.total)}) → suggested fee:{' '}
            <strong className="text-gray-900">{suggestedFeeRangeLabel(band)}</strong>
          </p>

          {band.contactRequired ? (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900">
              Contact LinqSync to negotiate your success fee before publishing.
            </div>
          ) : (
            <>
              <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input
                  type="radio"
                  name="success-fee-mode"
                  checked={useSuggestedFee}
                  onChange={() => onUseSuggestedFeeChange(true)}
                  className="text-brand-orange focus:ring-brand-orange"
                />
                Accept suggested rate ({suggested}%)
              </label>
              <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input
                  type="radio"
                  name="success-fee-mode"
                  checked={!useSuggestedFee}
                  onChange={() => onUseSuggestedFeeChange(false)}
                  className="text-brand-orange focus:ring-brand-orange"
                />
                Enter custom rate
              </label>
              {!useSuggestedFee && (
                <CommissionRow
                  label="Custom success fee"
                  value={linqsyncFeePct ?? ''}
                  suffix="%"
                  onChange={(n) => onLinqsyncFeePctChange(n > 0 ? n : null)}
                />
              )}
              {linqsyncFeePct != null && linqsyncFeeDollars != null && (
                <p className="text-sm text-gray-500">
                  Agreed rate: <strong className="text-gray-900">{linqsyncFeePct}%</strong>
                  {' · '}
                  Estimated fee at close:{' '}
                  <span className="font-semibold text-brand-orange">
                    {formatUsdFromCents(linqsyncFeeDollars)}
                  </span>
                  {' '}
                  (recorded when you publish)
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function CommissionRow({
  label,
  value,
  suffix,
  onChange,
  disabled,
}: {
  label: string;
  value: number | '';
  suffix: string;
  onChange?: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-12 gap-3 items-center">
      <div className="col-span-4 text-xs text-gray-500">{label}</div>
      <div className="col-span-7">
        <input
          className={`input ${disabled ? 'opacity-70' : ''}`}
          type="number"
          min={0}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange?.(parseFloat(e.target.value) || 0)}
        />
      </div>
      <div className="col-span-1 text-xs text-gray-400">{suffix}</div>
    </div>
  );
}

function BreakdownRow({
  label,
  amount,
  highlight,
}: {
  label: string;
  amount: string;
  highlight?: boolean;
}) {
  return (
    <div className="flex items-center justify-between">
      <span>{label}</span>
      <span className={`font-semibold ${highlight ? 'text-brand-orange' : ''}`}>{amount}</span>
    </div>
  );
}
