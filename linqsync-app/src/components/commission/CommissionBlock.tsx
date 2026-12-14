import { formatUsdFromCents, calcCommission, type CommissionSplit } from '../../lib/commission';

type Props = {
  /** The brief's real commission. Callers render nothing when a brief has none. */
  split: CommissionSplit;
  subtitle?: string;
  guest?: boolean;
  /** Inset rounded banner inside a white card (dashboard brief cards) */
  inset?: boolean;
};

export function CommissionBlock({
  split,
  subtitle = 'Paid to whoever brings the winning GC · On contract signing',
  guest = false,
  inset = false,
}: Props) {
  const c = calcCommission(split);

  const guestSubtitle = subtitle ?? `Refer the winning GC and earn ${formatUsdFromCents(c.referrer)} · On contract signing`;
  const line = guest ? guestSubtitle : subtitle;

  return (
    <div
      className={
        inset
          ? 'rounded-xl bg-[#232f3e] text-white px-5 py-5 md:px-6 md:py-6'
          : 'bg-[#232f3e] text-white px-6 py-5 md:px-7 md:py-6'
      }
    >
      <div className="flex items-center gap-2 mb-4">
        <span className="w-2.5 h-2.5 shrink-0 bg-slate-500/90" aria-hidden />
        <span className="text-[10px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
          Referral commission on this brief
        </span>
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="text-[2rem] md:text-[2.25rem] font-bold leading-none tracking-tight text-white">
            {formatUsdFromCents(c.total)}
          </div>
          <p className="text-[13px] text-slate-400 mt-2.5 leading-snug">{line}</p>
        </div>

        <div className="flex gap-2 shrink-0 lg:pb-0.5">
          {guest ? (
            <>
              <SplitBox amount={formatUsdFromCents(c.referrer)} label="You earn" />
              <SplitBox amount={formatUsdFromCents(c.upline)} label="Your upline" />
            </>
          ) : (
            <>
              <SplitBox amount={formatUsdFromCents(c.referrer)} label="Referrer" />
              <SplitBox amount={formatUsdFromCents(c.upline)} label="Their upline" />
              <SplitBox amount={formatUsdFromCents(c.platform)} label="LinqSync" />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function SplitBox({ amount, label }: { amount: string; label: string }) {
  return (
    <div className="rounded-lg bg-[#2d3a4d] border border-white/[0.06] px-3 py-2.5 text-center min-w-[76px]">
      <div className="text-[15px] font-bold text-white leading-tight">{amount}</div>
      <div className="text-[10px] text-slate-400 mt-1">{label}</div>
    </div>
  );
}
