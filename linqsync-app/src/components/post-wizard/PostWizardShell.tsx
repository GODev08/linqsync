import type { WizardStep } from '../../lib/postWizard';

const STEP_LABELS: Record<WizardStep, string> = {
  1: 'Project details',
  2: 'Brief sections',
  3: 'Referral commission',
  4: 'Authority confirmation',
};

export function PostWizardShell({
  step,
  children,
}: {
  step: WizardStep;
  children: React.ReactNode;
}) {
  return (
    <div className="card overflow-hidden shadow-sm">
      <div className="bg-slate-900 text-white px-6 py-3 flex items-center justify-between">
        <div className="text-sm font-semibold">{STEP_LABELS[step]}</div>
        <div className="text-xs text-slate-400">Step {step} of 4</div>
      </div>
      <div className="p-6 bg-white">{children}</div>
    </div>
  );
}
