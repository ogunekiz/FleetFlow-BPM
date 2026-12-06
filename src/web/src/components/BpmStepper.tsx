import type { ApprovalStepItem } from '../types/fleetflow';

interface Props {
  steps: ApprovalStepItem[];
  currentStep: number;
}

const ROLE_LABELS: Record<string, string> = {
  FleetManager: 'Filo Müdürü',
  FinanceDirector: 'Finans Direktörü',
  Admin: 'Sistem Yöneticisi',
};

const DECISION_LABELS: Record<string, string> = {
  Waiting: 'Onay Bekliyor',
  Approved: 'Onaylandı',
  Rejected: 'Reddedildi',
};

export function BpmStepper({ steps, currentStep }: Props) {
  return (
    <div className="mt-4 pt-3 border-t border-slate-100">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
        BPM Onay Akışı
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {steps.map((step, index) => {
          const isActive = step.stepOrder === currentStep && step.decision === 'Waiting';

          const styleClass =
            step.decision === 'Approved'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : step.decision === 'Rejected'
              ? 'bg-rose-50 text-rose-700 border-rose-200'
              : isActive
              ? 'bg-amber-50 text-amber-800 border-amber-300 shadow-2xs'
              : 'bg-slate-50 text-slate-500 border-slate-200';

          return (
            <div key={step.stepOrder} className="flex items-center gap-2">
              <div
                className={`px-3 py-1.5 rounded-lg border text-xs flex items-center gap-2 ${styleClass}`}
              >
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/80 text-[11px] font-bold border border-current/15">
                  {step.stepOrder}
                </span>
                <span className="font-semibold">
                  {ROLE_LABELS[step.requiredRole] ?? step.requiredRole}
                </span>
                <span className="text-[11px] opacity-80">
                  ({DECISION_LABELS[step.decision] ?? step.decision})
                </span>
              </div>
              {index < steps.length - 1 && (
                <span className="text-slate-300 font-bold text-xs">→</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}