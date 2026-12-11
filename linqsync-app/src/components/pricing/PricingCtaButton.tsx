import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../store/authStore';
import { beginFreeJoinFlow } from '../../lib/pricingCheckout';

type Props = {
  variant: 'dark' | 'orange';
  children: React.ReactNode;
  className?: string;
};

export function PricingCtaButton({ variant, children, className = '' }: Props) {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const [loading, setLoading] = useState(false);

  const base =
    variant === 'orange'
      ? 'bg-brand-orange hover:bg-brand-orange-dark text-white'
      : 'bg-[#1a2533] hover:bg-[#243044] text-white';

  const handleClick = async () => {
    setLoading(true);
    const result = await beginFreeJoinFlow(user, navigate);
    setLoading(false);
    if (result.error) {
      toast.error(result.error, { duration: 7000 });
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={loading}
      className={`block w-full text-center rounded-xl font-semibold py-3.5 px-4 transition-colors disabled:opacity-60 ${base} ${className}`}
    >
      {loading ? 'Redirecting…' : children}
    </button>
  );
}
