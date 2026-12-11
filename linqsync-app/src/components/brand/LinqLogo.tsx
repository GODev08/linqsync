import { Link } from 'react-router-dom';
import { LinqLogoMark } from './LinqLogoMark';

type Variant = 'navbar' | 'dark' | 'light';

type Props = {
  variant?: Variant;
  className?: string;
  linkTo?: string;
  /** Show cream/gold mark image (default true). Set false for wordmark-only. */
  showMark?: boolean;
  markVariant?: 'cream' | 'gold';
};

function LogoWordmark({ variant }: { variant: Variant }) {
  const base = 'text-[1.125rem] font-semibold lowercase tracking-normal leading-none';

  if (variant === 'light') {
    return (
      <span className={base}>
        <span className="text-[#1a2533]">linq</span>
        <span className="text-[#c0704d]">sync</span>
      </span>
    );
  }

  return (
    <span className={base}>
      <span className="text-white">linq</span>
      <span className="text-[#c0704d]">sync</span>
    </span>
  );
}

export function LinqLogo({
  variant = 'dark',
  className = '',
  linkTo = '/',
  showMark = true,
  markVariant = 'cream',
}: Props) {
  const wordmarkVariant = variant === 'navbar' ? 'dark' : variant;

  const inner = (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {showMark && <LinqLogoMark variant={markVariant} size={28} />}
      <LogoWordmark variant={wordmarkVariant} />
    </span>
  );

  if (linkTo) {
    return (
      <Link to={linkTo} className="hover:opacity-90 transition-opacity" aria-label="LinqSync home">
        {inner}
      </Link>
    );
  }
  return inner;
}
