/**
 * Reject / Hold quick actions shared by the pipeline grid and Candidate 360°.
 * Both ask for a reason (logged to the candidate's activity trail — and for
 * Reject the API queues the rejection email, BRD §10.4) and then post the
 * status change.
 */

'use client';

import { useCallback } from 'react';
import { useConfirm, useToast } from '@/components/ui';

export interface StatusOption { id: number; statusCode: string; statusName: string; color?: string | null; stageCategory?: string }

export interface StageActionTarget { id: number; fullName: string }

export function useStageActions(statuses: StatusOption[], onDone?: (candidateId: number, status: StatusOption) => void) {
  const { prompt } = useConfirm();
  const toast = useToast();

  const post = useCallback(
    async (target: StageActionTarget, code: 'REJECTED' | 'ON_HOLD', remarks: string) => {
      const status = statuses.find((s) => s.statusCode === code);
      if (!status) {
        toast.error(`Status "${code}" is missing from the Recruitment Status master`);
        return;
      }
      const res = await fetch(`/api/recruitment/candidates/${target.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statusId: status.id, remarks }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        toast.error(json.error ?? 'Failed to update stage');
        return;
      }
      toast.success(`${target.fullName} → ${status.statusName}`);
      onDone?.(target.id, status);
    },
    [statuses, toast, onDone],
  );

  const reject = useCallback(
    async (target: StageActionTarget) => {
      const reason = await prompt({
        title: `Reject ${target.fullName}?`,
        message: 'The reason is logged on the candidate and a rejection email is queued.',
        placeholder: 'Reason for rejection',
        confirmLabel: 'Reject',
        required: true,
        multiline: true,
      });
      if (reason === null) return;
      await post(target, 'REJECTED', reason);
    },
    [prompt, post],
  );

  const hold = useCallback(
    async (target: StageActionTarget) => {
      const reason = await prompt({
        title: `Put ${target.fullName} on hold?`,
        message: 'The candidate stays in the pipeline but leaves the active stages until the stage is changed again.',
        placeholder: 'Why is this on hold?',
        confirmLabel: 'Put on hold',
        required: true,
        multiline: true,
      });
      if (reason === null) return;
      await post(target, 'ON_HOLD', reason);
    },
    [prompt, post],
  );

  return { reject, hold };
}
