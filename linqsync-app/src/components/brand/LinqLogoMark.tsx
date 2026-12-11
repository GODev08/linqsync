/** Served from public/logo.jpg (repo root logo.jpg copied at build/deploy). */
export const LOGO_SRC = '/logo.jpg';

type Variant = 'cream' | 'gold';

type Props = {
  /** Kept for API compatibility; same logo asset for all surfaces. */
  variant?: Variant;
  size?: number;
  className?: string;
};

export function LinqLogoMark({ size = 22, className = '' }: Props) {
  return (
    <img
      src={LOGO_SRC}
      alt=""
      style={{ height: size, width: 'auto' }}
      className={`shrink-0 object-contain ${className}`}
      aria-hidden
    />
  );
}
