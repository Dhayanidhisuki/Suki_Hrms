import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/learning/shared', () => ({ callerEmployeeId: vi.fn(), isLearningHrSide: vi.fn() }));

import { mayReadDocument } from '@/lib/learning/documentAccess';

// An employee login used to get every training document of the company (2026-12-01).
const own = { employeeId: 5, scheduleIds: new Set([10]), programIds: new Set([20]) };
const doc = (docType: string, link: Partial<{ employeeId: number; trainingScheduleId: number; trainingProgramId: number }> = {}) => ({
  docType, employeeId: null, trainingScheduleId: null, trainingProgramId: null, ...link,
});

describe('mayReadDocument', () => {
  it('opens what is addressed to the employee, whatever the type', () => {
    expect(mayReadDocument(doc('CERTIFICATE', { employeeId: 5 }), own)).toBe(true);
    expect(mayReadDocument(doc('MATERIAL', { employeeId: 6, trainingProgramId: 20 }), own)).toBe(false);
  });

  it('opens materials and policies of the employee’s own trainings only', () => {
    expect(mayReadDocument(doc('MATERIAL', { trainingScheduleId: 10 }), own)).toBe(true);
    expect(mayReadDocument(doc('POLICY', { trainingProgramId: 20 }), own)).toBe(true);
    expect(mayReadDocument(doc('MATERIAL', { trainingScheduleId: 11 }), own)).toBe(false);
    expect(mayReadDocument(doc('MATERIAL', { trainingProgramId: 21 }), own)).toBe(false);
  });

  it('keeps invoices, attendance sheets and unlinked files with HR', () => {
    expect(mayReadDocument(doc('INVOICE', { trainingScheduleId: 10 }), own)).toBe(false);
    expect(mayReadDocument(doc('ATTENDANCE_SHEET', { trainingScheduleId: 10 }), own)).toBe(false);
    expect(mayReadDocument(doc('MATERIAL'), own)).toBe(false);
    expect(mayReadDocument(doc('POLICY'), own)).toBe(true);
  });
});
