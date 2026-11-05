/**
 * Keeps a joining in step with its checklist: once nothing mandatory is left it
 * moves to "Joining Approval", which is what the Approvals > Employee Joining
 * queue and its badge look for. If an item is un-ticked it moves back.
 */

import { prisma } from '@/lib/prisma';
import { setCandidateStatus } from './status-transitions';

export async function refreshJoiningStage(candidateId: number): Promise<void> {
  const joining = await prisma.candidateJoining.findUnique({ where: { candidateId }, select: { id: true, joiningStatus: true, approvalStatus: true } });
  if (!joining || joining.approvalStatus !== 'Pending') return;

  const pending = await prisma.candidateChecklistItem.count({
    where: { candidateId, status: 'Not Received', checklistMaster: { mandatory: true } },
  });

  if (pending === 0 && joining.joiningStatus === 'Joining Pending') {
    await prisma.candidateJoining.update({ where: { id: joining.id }, data: { joiningStatus: 'Joining Approval' } });
    await setCandidateStatus(candidateId, 'JOINING_APPROVAL', { action: 'Joining checklist complete — sent for approval' });
  } else if (pending > 0 && joining.joiningStatus === 'Joining Approval') {
    await prisma.candidateJoining.update({ where: { id: joining.id }, data: { joiningStatus: 'Joining Pending' } });
    await setCandidateStatus(candidateId, 'JOINING_PENDING', { action: 'Joining checklist reopened' });
  }
}
