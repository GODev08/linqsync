import { Link } from 'react-router-dom';

type Stat = {
  label: string;
  value: string;
  highlight?: 'orange' | 'gold';
  to?: string;
};

type Props = {
  stats: Stat[];
};

export function DashboardStats({ stats }: Props) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
      {stats.map((s) => (
        <Link
          key={s.label}
          to={s.to ?? '/dashboard'}
          className="group bg-white rounded-xl border border-gray-200/90 shadow-sm px-4 py-7 text-center transition-colors hover:border-brand-orange/40 hover:bg-orange-50/30 focus:outline-none focus:ring-2 focus:ring-brand-orange/40"
        >
          <div
            className={`text-3xl md:text-4xl font-black leading-none tracking-tight ${
              s.highlight === 'gold' ? 'text-amber-500' : 'text-brand-orange'
            }`}
          >
            {s.value}
          </div>
          <div className="text-xs text-gray-500 mt-2.5 font-semibold group-hover:text-gray-700">
            {s.label}
          </div>
        </Link>
      ))}
    </div>
  );
}
