import { Link } from 'react-router-dom';
import { formatRelativeTime } from '../../lib/utils';

export type ActivityItem = {
  id: string;
  projectId: string;
  projectTitle: string;
  label: string;
  detail: string;
  at: string;
};

type Props = {
  items: ActivityItem[];
  emptyMessage?: string;
};

export function DashboardRecentActivity({ items, emptyMessage }: Props) {
  return (
    <section className="mt-10">
      <h2 className="text-lg md:text-xl font-bold text-gray-900 mb-4">Recent activity</h2>
      {items.length === 0 ? (
        <p className="text-sm text-gray-500">{emptyMessage ?? 'Activity will appear as guests view and respond to your briefs.'}</p>
      ) : (
        <ul className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                to={`/projects/${item.projectId}`}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 px-4 py-3 hover:bg-gray-50 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{item.label}</p>
                  <p className="text-xs text-gray-500 truncate">
                    {item.projectTitle} · {item.detail}
                  </p>
                </div>
                <span className="text-xs text-gray-400 shrink-0">{formatRelativeTime(item.at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
