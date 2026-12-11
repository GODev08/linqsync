import type { ReferralTreeNode } from '../../types/database';
import { getRoleLabel } from '../../lib/utils';
import { groupTreeByLevel } from '../../lib/earnings';
import { Users } from 'lucide-react';

type Props = {
  tree: ReferralTreeNode[];
  maxLevel?: number;
};

export function ReferralTreePanel({ tree, maxLevel = 5 }: Props) {
  const byLevel = groupTreeByLevel(tree);

  if (tree.length === 0) {
    return (
      <div className="py-10 text-center text-gray-500">
        <Users size={28} className="mx-auto text-gray-300 mb-2" />
        <p className="font-medium text-gray-700">No recruits in your tree yet</p>
        <p className="text-sm mt-1 max-w-md mx-auto">
          Share your referral link. When members join with your code, they appear here by level (up to{' '}
          {maxLevel}).
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {Array.from({ length: maxLevel }, (_, i) => i + 1).map((level) => {
        const members = byLevel.get(level) ?? [];
        if (members.length === 0) return null;

        return (
          <div key={level} className="border border-gray-100 rounded-xl overflow-hidden">
            <div className="bg-slate-50 px-4 py-2 flex items-center justify-between">
              <span className="text-xs font-bold tracking-wide text-slate-600 uppercase">
                Level {level}
              </span>
              <span className="text-xs text-gray-500">
                {members.length} member{members.length !== 1 ? 's' : ''}
              </span>
            </div>
            <ul className="divide-y divide-gray-50">
              {members.map((m) => (
                <li
                  key={m.member_id}
                  className="px-4 py-2.5 flex items-center justify-between gap-2"
                  style={{ paddingLeft: `${12 + (level - 1) * 8}px` }}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{m.member_name}</p>
                    <p className="text-xs text-gray-500">{getRoleLabel(m.member_role)}</p>
                  </div>
                  <span className="text-[10px] font-semibold text-primary-600 bg-primary-50 px-2 py-0.5 rounded-full shrink-0">
                    L{level}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
