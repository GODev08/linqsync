import { Link } from 'react-router-dom';
import { FolderOpen } from 'lucide-react';

export function PortfolioPage() {
  return (
    <div className="animate-fade-in max-w-2xl mx-auto">
      <div className="page-header text-center">
        <h1 className="page-title">Portfolio</h1>
        <p className="page-subtitle">Showcase your completed work and credentials.</p>
      </div>

      <div className="card card-body text-center py-14 px-6">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
          <FolderOpen size={32} strokeWidth={1.5} />
        </div>
        <p className="inline-flex items-center rounded-full bg-brand-orange/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-orange">
          Coming soon
        </p>
        <h2 className="mt-4 text-xl font-bold text-gray-900">Portfolio is on the way</h2>
        <p className="mt-2 text-sm text-gray-600 max-w-md mx-auto leading-relaxed">
          You will be able to curate project highlights, photos, and credentials on your
          professional profile. Full functionality will ship in a future phase.
        </p>
        <Link to="/dashboard" className="btn-primary inline-flex mt-8">
          Back to project briefs
        </Link>
      </div>
    </div>
  );
}
