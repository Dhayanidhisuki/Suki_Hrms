/**
 * Preset layout for the SUKI-style full-form payslip (A4, labels + grid
 * painted into the uploaded PDF). Offered in the layout editor as a starting
 * point; coordinates were measured from that template's own text positions.
 * PDF user space (origin bottom-left, points).
 */

import type { LayoutCell, TemplateLayout } from '@/lib/document-template-layout';

const C1 = 115;
const C2 = 288;
const C3 = 427;
const R = 'right' as const;

const info: LayoutCell[] = [
  { name: 'month', x: 250, y: 727.8, w: 112, h: 13, cover: true },
  { name: 'employeeName', x: C1, y: 703.9, w: 98, h: 13, size: 7.5 },
  { name: 'uanNumber', x: C2, y: 703.9, w: 86, h: 13 },
  { name: 'workingDays', x: C3, y: 703.9, w: 110, h: 13, align: R },
  { name: 'employeeCode', x: C1, y: 686.3, w: 95, h: 13 },
  { name: 'esiNumber', x: C2, y: 686.3, w: 86, h: 13 },
  { name: 'payDays', x: C3, y: 686.3, w: 110, h: 13, align: R },
  { name: 'department', x: C1, y: 668.7, w: 95, h: 13 },
  { name: 'bankAccountNo', x: C2, y: 668.7, w: 86, h: 13 },
  { name: 'designation', x: C1, y: 651.1, w: 98, h: 13, size: 7.5 },
  { name: 'bankName', x: C2, y: 651.1, w: 86, h: 13 },
  { name: 'lopDays', x: C3, y: 651.1, w: 110, h: 13, align: R },
  { name: 'dateOfJoining', x: C1, y: 633.6, w: 95, h: 13 },
  { name: 'generatedDate', x: C2, y: 633.6, w: 86, h: 13 },
];

const row1: LayoutCell[] = [
  { name: 'earn_1_name', x: 48, y: 596.5, w: 138, h: 13, cover: true },
  { name: 'earn_1_fixed', x: 192, y: 596.5, w: 90, h: 13, align: R, cover: true },
  { name: 'earn_1_pay', x: 287, y: 596.5, w: 70, h: 13, align: R, cover: true },
  { name: 'ded_1_name', x: 360, y: 596.5, w: 127, h: 13, cover: true },
  { name: 'ded_1_amt', x: 488, y: 596.5, w: 54, h: 13, align: R, cover: true },
];

const summary: LayoutCell[] = [
  { name: 'fixedGross', x: 130, y: 449.5, w: 78, h: 13, align: R },
  { name: 'grossEarnings', x: 280, y: 449.5, w: 68, h: 13, align: R },
  { name: 'totalDeductions', x: 434, y: 449.5, w: 52, h: 13, align: R },
  // The "Net Amount:" label ends at the frame's right edge, so the figure
  // sits to its left instead of spilling outside the border.
  { name: 'netSalary', x: 418, y: 432.5, w: 70, h: 13, align: R },
];

export const SUKI_PAYSLIP_LAYOUT: TemplateLayout = {
  v: 1,
  cells: [...info, ...row1, ...summary],
  table: { count: 8, pitch: 18.14 },
};
