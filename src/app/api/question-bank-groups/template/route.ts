/**
 * GET /api/question-bank-groups/template — the question upload sheet (Online
 * Learning BRD §3): headers plus the two sample rows from the BRD.
 */

import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { learningAuth } from '@/lib/learning/shared';
import { SHEET_HEADERS } from '@/lib/learning/courseTest';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const aoa: (string | number)[][] = [
    [...SHEET_HEADERS],
    ['Which extinguisher is used for an electrical fire?', 'Water', 'CO2', 'Foam', 'Wet chemical', 'B', 2, 0.5, 'Water and foam conduct electricity'],
    ['Which of these should not be used on an electrical fire?', 'Water', 'Foam', 'CO2', 'Dry powder', 'A,B', 2, 0.5, 'Both conduct electricity'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 55 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 9 }, { wch: 7 }, { wch: 14 }, { wch: 40 }];
  const notes = XLSX.utils.aoa_to_sheet([
    ['How to fill the sheet'],
    ['One question per row. Keep the header row as it is.'],
    ['Options: fill A and B at least; add Option E … Option H columns for more.'],
    ['Correct: the option letter, or several letters for several correct answers (e.g. A,B).'],
    ['"All of the above": put it as the last option; it stays last when options are shuffled.'],
    ['Marks: whole number, default 1. Negative marks: taken off for a wrong answer, default 0.'],
    ['If any row has a mistake, nothing is saved — the screen lists each row to fix.'],
  ]);
  notes['!cols'] = [{ wch: 95 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Questions');
  XLSX.utils.book_append_sheet(wb, notes, 'Instructions');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="question-upload-template.xlsx"',
    },
  });
}
