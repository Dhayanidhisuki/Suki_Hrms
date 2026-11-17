/**
 * Candidate pipeline stage groups, in progression order — shared by the
 * pipeline stepper and StageGuide in Candidate 360°. `closed` is a terminal
 * exit (rejected / on hold / withdrawn / cancelled), not a step you move
 * through, so it's part of the key union but left out of STAGE_STEPS.
 */

export type StageGroupKey =
  | 'applied'
  | 'screening'
  | 'interview'
  | 'verification'
  | 'selection'
  | 'offer'
  | 'joining'
  | 'closed';

export const STAGE_STEPS: { key: StageGroupKey; label: string }[] = [
  { key: 'applied', label: 'Applied' },
  { key: 'screening', label: 'Screening' },
  { key: 'interview', label: 'Interview' },
  { key: 'verification', label: 'Document Verification' },
  { key: 'selection', label: 'Final Selection' },
  { key: 'offer', label: 'Offer' },
  { key: 'joining', label: 'Joining' },
];
