/**
 * Browser side of the asset register bulk upload (2026-12-04): the template
 * IT support downloads from ESS → Asset Desk → Asset Register, the same file
 * with a Problems column for "Download rows with problems", and reading an
 * uploaded file into rows (assetRegisterBulk.ts rowsFromSheet).
 *
 * The template has drop-downs on Asset Type, Branch, Status and Allocated To,
 * fed by its own reference sheets (Asset Types, Branches, Employees), through
 * /api/templates/xlsx (src/lib/templateDownload.ts).
 */

import * as XLSX from 'xlsx';
import { downloadTemplateWithDropdowns, type DropdownRule } from './templateDownload';
import { BULK_COLUMNS, MAX_BULK_UNITS, MAX_QUANTITY, PROBLEMS_HEADER, rowsFromSheet, type BulkRowIn } from './assetRegisterBulk';
import { ITEM_STATUSES } from './assetRegister';
import type { AssetBranch } from './assetRegister';
import type { AssetPerson, AssetTypeRow } from './assetBook';

export const ASSETS_SHEET = 'Assets';
const HEADERS = BULK_COLUMNS.map((c) => c.header);
const col = (field: (typeof BULK_COLUMNS)[number]['field']) => BULK_COLUMNS.findIndex((c) => c.field === field);

const READ_ME: string[][] = [
  ['Asset Register — bulk upload'],
  [],
  ['How to fill'],
  ['1', 'One row per asset on the "Assets" sheet. For identical items without serial numbers (e.g. 20 mice), use one row with Quantity 20.'],
  ['2', 'Asset Type is the only must-fill column. Pick it from the drop-down (the list is on the "Asset Types" sheet). New types are added on Asset Types first.'],
  ['3', 'Asset Tag: leave blank and one is made for you from the type code — LAPTOP-0001, LAPTOP-0002… Type your own if the asset already has a sticker.'],
  ['4', 'Serial Number, Make, Model, RAM, ROM / Storage, OS: blank Make / Model / RAM / ROM / OS are taken from the asset type. Purchase Value blank = the asset type value.'],
  ['5', 'Branch: where the asset is kept (Chennai, Hosur…). Needed for an asset in stock.'],
  ['6', 'Status: In Stock (blank = In Stock), Under Repair or Retired.'],
  ['7', 'Allocated To (Emp ID): fill only if the asset is with an employee now. It is then placed in that employee\'s branch, and Status must be blank. Allocated Date blank = today.'],
  ['8', 'Dates as DD-MM-YYYY. Amounts as plain numbers.'],
  [],
  ['Already on an employee\'s Assets tab?'],
  ['', 'If the employee already has this asset type on their Assets tab (entered before the register), the row is linked to it — no second allocation is made. Put the same serial number to pick the right one.'],
  [],
  ['After uploading'],
  ['', 'The Asset Desk checks every row first and shows what will be added or the problem in each row. Only rows without problems are added. "Download rows with problems" gives this sheet back with a Problems column — fix and upload those rows again.'],
  ['', `Up to ${MAX_BULK_UNITS} assets per upload; Quantity up to ${MAX_QUANTITY} per row.`],
  [],
  ['Rows that are stopped'],
  ['', 'Unknown or inactive asset type; unknown branch or Emp ID; employee has left; asset tag or serial already in the register or repeated in the file; serial already with another employee; Under Repair / Retired with Allocated To; Quantity above 1 with a tag, serial or employee; a date or amount that cannot be read.'],
];

function sheet(rows: (string | number | null)[][], widths: number[]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = widths.map((wch) => ({ wch }));
  return ws;
}

const WIDTHS: Record<string, number> = { assetType: 24, assetTag: 16, serialNumber: 20, model: 20, allocatedTo: 20, notes: 30, branch: 18 };

export interface TemplateLists {
  assetTypes: AssetTypeRow[];
  branches: AssetBranch[];
  employees: AssetPerson[];
}

/**
 * Downloads the template — blank, or with `rows` (and their problems) filled
 * in for "Download rows with problems".
 */
export async function downloadAssetTemplate(lists: TemplateLists, rows?: { input: BulkRowIn; problems: string[] }[]) {
  const withProblems = !!rows?.length;
  const headers = withProblems ? [...HEADERS, PROBLEMS_HEADER] : HEADERS;
  const body = (rows ?? []).map(({ input, problems }) => [
    ...BULK_COLUMNS.map((c) => input[c.field] ?? null),
    ...(withProblems ? [problems.join(' ')] : []),
  ]);
  const widths = [...BULK_COLUMNS.map((c) => WIDTHS[c.field] ?? 14), ...(withProblems ? [70] : [])];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet([headers, ...body], widths), ASSETS_SHEET);
  XLSX.utils.book_append_sheet(wb, sheet(READ_ME, [10, 120]), 'Read Me First');
  const types = lists.assetTypes.filter((t) => t.isActive);
  XLSX.utils.book_append_sheet(
    wb,
    sheet(
      [['Asset Type', 'Code', 'Device Type', 'Make', 'Model', 'RAM', 'ROM', 'OS', 'Value'], ...types.map((t) => [t.name, t.code ?? '', t.deviceType ?? '', t.make ?? '', t.model ?? '', t.ram ?? '', t.rom ?? '', t.os ?? '', t.defaultValue === null || t.defaultValue === undefined || t.defaultValue === '' ? null : Number(t.defaultValue)])],
      [26, 12, 16, 14, 20, 10, 14, 14, 12],
    ),
    'Asset Types',
  );
  XLSX.utils.book_append_sheet(wb, sheet([['Branch', 'Headcount'], ...lists.branches.map((b) => [b.name, b.headcount])], [26, 12]), 'Branches');
  const people = lists.employees.filter((e) => e.isActive && e.empId && e.empId !== '-');
  XLSX.utils.book_append_sheet(
    wb,
    sheet([['Emp ID', 'Employee', 'Branch', 'Department'], ...people.map((e) => [e.empId, e.name, e.branch ?? '', e.department ?? ''])], [14, 28, 18, 22]),
    'Employees',
  );

  const toRow = Math.max(1000, body.length + 200);
  const dropdowns: DropdownRule[] = [
    { sheet: ASSETS_SHEET, header: BULK_COLUMNS[col('assetType')].header, source: { sheet: 'Asset Types', header: 'Asset Type' }, toRow },
    { sheet: ASSETS_SHEET, header: BULK_COLUMNS[col('branch')].header, source: { sheet: 'Branches', header: 'Branch' }, toRow },
    { sheet: ASSETS_SHEET, header: BULK_COLUMNS[col('status')].header, values: ITEM_STATUSES.map((s) => s.label), toRow },
    { sheet: ASSETS_SHEET, header: BULK_COLUMNS[col('allocatedTo')].header, source: { sheet: 'Employees', header: 'Emp ID' }, toRow },
  ];
  const stamp = new Date().toISOString().slice(0, 10);
  await downloadTemplateWithDropdowns(wb, withProblems ? `asset-register-problems-${stamp}` : `asset-register-template-${stamp}`, dropdowns, {
    textCols: { [ASSETS_SHEET]: [col('assetTag'), col('serialNumber'), col('allocatedTo')], Employees: [0] },
  });
}

/** An uploaded file → its asset rows (the "Assets" sheet, else the first sheet that has an Asset Type column). */
export async function readAssetFile(file: File): Promise<{ rows: BulkRowIn[]; error: string | null }> {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  } catch {
    return { rows: [], error: 'This file could not be read. Upload the .xlsx template.' };
  }
  const names = [ASSETS_SHEET, ...wb.SheetNames.filter((n) => n !== ASSETS_SHEET)].filter((n) => wb.Sheets[n]);
  let first: { rows: BulkRowIn[]; error: string | null } | null = null;
  for (const name of names) {
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, blankrows: false });
    const got = rowsFromSheet(aoa);
    if (!got.error) return got.rows.length ? got : { rows: [], error: 'The Assets sheet has no filled rows.' };
    first ??= got;
  }
  return first ?? { rows: [], error: 'The file has no sheets.' };
}
