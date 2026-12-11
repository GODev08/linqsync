import { Link } from 'react-router-dom';
import type { DashboardBrief } from '../../lib/dashboardDemo';
import { BriefCard } from '../brief/BriefCard';

type Props = {
  briefs: DashboardBrief[];
  showDemoHint?: boolean;
};

export function DashboardBriefsSection({ briefs, showDemoHint }: Props) {
  return (
    <section>
      <h2 className="text-lg md:text-xl font-bold text-gray-900 mb-5">Active project briefs</h2>

      {showDemoHint && (
        <p className="text-sm text-gray-500 mb-4 -mt-2">
          Sample briefs below —{' '}
          <Link to="/projects/new" className="text-brand-orange font-semibold hover:underline">
            post your own
          </Link>{' '}
          to replace these.
        </p>
      )}

      <div className="space-y-5 md:space-y-6">
        {briefs.map((p) => (
          <BriefCard key={p.id} project={p} />
        ))}
      </div>
    </section>
  );
}
