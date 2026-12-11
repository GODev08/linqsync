import { Link } from 'react-router-dom';

const links = [
  { to: '/projects/new', label: 'Post + Commission', desc: 'Publish a new brief' },
  { to: '/invites', label: 'Invites', desc: 'Email or phone invites' },
  { to: '/bids', label: 'Bids', desc: 'All incoming bids' },
  { to: '/messages', label: 'Messages', desc: 'Direct messages' },
];

export function DashboardQuickLinks() {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-bold text-gray-900 mb-3">Quick links</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {links.map((link) => (
          <Link
            key={link.to}
            to={link.to}
            className="rounded-xl border border-gray-200 bg-white px-4 py-3 hover:border-brand-orange/40 hover:shadow-sm transition-all"
          >
            <p className="text-sm font-semibold text-gray-900">{link.label}</p>
            <p className="text-xs text-gray-500 mt-0.5">{link.desc}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
