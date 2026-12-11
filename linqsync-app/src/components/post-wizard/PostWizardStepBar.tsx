import type { WizardStep } from '../../lib/postWizard';

const STEPS = 4;

export function PostWizardStepBar({ current }: { current: WizardStep }) {
  return (
    <div className="flex gap-1 mb-6" aria-label={`Step ${current} of ${STEPS}`}>
      {Array.from({ length: STEPS }, (_, i) => {
        const n = (i + 1) as WizardStep;
        const done = n < current;
        const active = n === current;
        return (
          <div
            key={n}
            className={`flex-1 h-1 rounded-full transition-colors ${
              done ? 'bg-emerald-600' : active ? 'bg-brand-orange' : 'bg-gray-200'
            }`}
          />
        );
      })}
    </div>
  );
}
