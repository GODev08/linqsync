import type { CollaborationStage } from '../../lib/collaborationRoom';
import { COLLABORATION_STAGES } from '../../lib/collaborationRoom';

type StageMeta = {
  countLabel: string;
  done: boolean;
  locked: boolean;
};

type Props = {
  active: CollaborationStage;
  onSelect: (stage: CollaborationStage) => void;
  meta: Record<CollaborationStage, StageMeta>;
};

export function StagePipeline({ active, onSelect, meta }: Props) {
  return (
    <div className="overflow-x-auto -mx-1 px-1 mb-5 scrollbar-thin">
      <div className="flex min-w-[36rem] border border-[#E0DBD0] rounded-[10px] overflow-hidden bg-white">
      {COLLABORATION_STAGES.map((stage, index) => {
        const m = meta[stage.id];
        const isActive = active === stage.id;
        const isDone = m.done && !isActive;

        return (
          <button
            key={stage.id}
            type="button"
            disabled={m.locked}
            onClick={() => !m.locked && onSelect(stage.id)}
            className={[
              'flex-1 py-3 px-2 text-center border-r border-[#E0DBD0] last:border-r-0 transition-colors',
              m.locked ? 'opacity-50 cursor-not-allowed bg-[#F0EDE5]' : 'cursor-pointer hover:bg-white',
              isActive ? 'bg-white border-b-[3px] border-b-brand-orange' : '',
              isDone ? 'bg-[#E5F3EC]' : !isActive ? 'bg-[#F0EDE5]' : '',
            ].join(' ')}
          >
            <div
              className={[
                'w-[22px] h-[22px] rounded-full mx-auto mb-1 flex items-center justify-center text-[0.65rem] font-semibold border',
                isActive ? 'bg-brand-orange text-white border-brand-orange' : '',
                isDone ? 'bg-[#1A6645] text-white border-[#1A6645]' : 'bg-[#F0EDE5] border-[#E0DBD0] text-gray-500',
              ].join(' ')}
            >
              {isDone ? '✓' : index + 1}
            </div>
            <div
              className={[
                'text-[0.65rem] font-semibold uppercase tracking-wide',
                isActive ? 'text-brand-orange' : isDone ? 'text-[#1A6645]' : 'text-gray-500',
              ].join(' ')}
            >
              {stage.name}
            </div>
            <div className="text-[0.6rem] text-gray-400 mt-0.5">{m.countLabel}</div>
          </button>
        );
      })}
      </div>
    </div>
  );
}
