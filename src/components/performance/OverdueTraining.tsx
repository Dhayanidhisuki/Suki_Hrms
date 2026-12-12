'use client';

/**
 * Overdue mandatory training at finalisation (2026-12-12). The finish APIs
 * (hr-finalize, manager-assessment on the Self → Manager chain) answer 409 with
 * { overdueTraining, finalizeCheck } when the cycle's learning rule says so:
 * WARN → this asks to finalise anyway (true = retry with
 * acknowledgeOverdueTraining), BLOCK → it says why and returns false.
 */

import type { ConfirmOptions } from '@/components/ui';
import { formatDate } from '@/lib/format-date';

export interface OverdueTrainingItem { kind: 'COURSE' | 'CLASSROOM'; title: string; dueDate: string; status: string }
interface Payload { error?: string; overdueTraining?: OverdueTrainingItem[]; finalizeCheck?: 'WARN' | 'BLOCK' | 'OFF' }

export function isOverdueTraining(payload: unknown): payload is Payload & { overdueTraining: OverdueTrainingItem[] } {
  return !!payload && Array.isArray((payload as Payload).overdueTraining);
}

function List({ items }: { items: OverdueTrainingItem[] }) {
  return (
    <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-sm">
      {items.map((t, i) => (
        <li key={i} className="flex justify-between gap-3 rounded border px-2 py-1" style={{ borderColor: 'var(--border-main)' }}>
          <span>{t.title} <span style={{ color: 'var(--text-muted)' }}>· {t.kind === 'COURSE' ? 'online course' : 'classroom'}</span></span>
          <span className="shrink-0" style={{ color: 'var(--danger)' }}>{t.status} · {formatDate(t.dueDate)}</span>
        </li>
      ))}
    </ul>
  );
}

/** true → the user chose to finalise anyway (WARN); false → stop (BLOCK, or the user went back). */
export async function confirmOverdueTraining(confirm: (options: ConfirmOptions) => Promise<boolean>, payload: Payload & { overdueTraining: OverdueTrainingItem[] }): Promise<boolean> {
  const block = payload.finalizeCheck === 'BLOCK';
  const ok = await confirm({
    title: block ? 'Mandatory training overdue' : 'Finalise with training overdue?',
    message: (
      <div>
        <p>{block
          ? 'This cycle does not allow finalising while mandatory training is overdue. The employee needs to finish these first:'
          : 'This employee has mandatory training overdue. You can still finalise, or go back and finalise once it is done.'}</p>
        <List items={payload.overdueTraining} />
      </div>
    ),
    confirmLabel: block ? 'OK' : 'Finalise anyway',
    tone: block ? undefined : 'danger',
  });
  return !block && ok;
}
