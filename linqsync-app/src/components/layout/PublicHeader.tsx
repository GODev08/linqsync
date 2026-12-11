import { AppTopBar } from './AppTopBar';

type Props = {
  active?: 'home' | 'dashboard' | 'discover' | 'pricing';
  shareTo?: string;
};

/** Public/marketing pages — same navbar as dashboard mockup */
export function PublicHeader({ active, shareTo }: Props) {
  return <AppTopBar activePage={active} shareTo={shareTo} />;
}
