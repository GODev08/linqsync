import { Link } from 'react-router-dom';
import { LinqLogo } from '../brand/LinqLogo';
import { getAppOrigin } from '../../lib/utils';

type Props = {
  ownerName?: string;
  sharePath?: string;
};

export function GuestBriefHeader({ ownerName, sharePath }: Props) {
  return (
    <header className="bg-slate-900 border-b border-slate-800 px-3 sm:px-6 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between sticky top-0 z-30 gap-3">
      <LinqLogo variant="dark" linkTo="/" className="shrink-0 hidden sm:inline-flex" />
      <div className="min-w-0 flex-1 order-3 sm:order-none w-full sm:w-auto basis-full sm:basis-auto">
        <div className="text-white text-xs sm:text-sm font-semibold leading-snug">
          Viewing brief · {ownerName ?? 'LinqSync member'}
        </div>
        {sharePath && (
          <div className="text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">
            {new URL(getAppOrigin()).host}
            {sharePath}
          </div>
        )}
      </div>
      <Link to="/signup" className="btn bg-brand-orange hover:bg-brand-orange-dark text-white btn-sm font-semibold shrink-0 order-2 sm:order-none">
        <span className="hidden sm:inline">Join free</span>
        <span className="sm:hidden">Join</span>
      </Link>
    </header>
  );
}
