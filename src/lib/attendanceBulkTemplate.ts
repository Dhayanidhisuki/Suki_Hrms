/**
 * Server-side builder for the styled attendance bulk-upload sheet (2026-11-18).
 *
 * Same columns and values the upload reads (AttendanceBulkTools.tsx parses by
 * header name), so this only adds layout: coloured header, locked-looking
 * ID / Name / Date columns, drop-downs for Shift, Status, Leave type and Half
 * day, status colours, a band per employee, frozen panes and a filter, plus a
 * "Read me" sheet. Row 1 must stay the header row — the importer reads it.
 *
 * exceljs can't be bundled into a client chunk, so the page posts its rows to
 * /api/workforce/attendance/bulk/template, which calls this. Built fresh, never
 * by re-saving a file (see employee-bulk-template-xlsx.ts for why).
 */

import ExcelJS from 'exceljs';

export interface TemplateRowIn {
  empId: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  shift?: string | null;
  status?: string | null;
  /** HH:MM */
  inTime?: string | null;
  outTime?: string | null;
  leaveType?: string | null;
  remarks?: string | null;
}

export const STATUS_LABELS = [
  'Present', 'Absent', 'Half day', 'On duty', 'Leave', 'Loss of pay',
  'Weekly off', 'Holiday', 'Permission', 'Missing punch',
];

const NAVY = 'FF17365D';
const ACCENT = 'FF1F4E78';
const ORANGE = 'FFF28C28';
const WHITE = 'FFFFFFFF';
const INK = 'FF243447';
const MUTED = 'FF5B6B7C';
const GRID = 'FFD6DEE8';
const LOCKED_HEAD = 'FF8A96A3';
const LOCKED_A = 'FFF2F4F7';
const LOCKED_B = 'FFE6EAEF';
const FONT = 'Aptos';

const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thin = (argb: string): Partial<ExcelJS.Border> => ({ style: 'thin', color: { argb } });

/** [header, width, editable] — order matches what the importer looks up by name. */
const COLUMNS: [string, number, boolean][] = [
  ['Emp ID', 11, false],
  ['Name', 26, false],
  ['Date', 13, false],
  ['Shift', 16, true],
  ['Status', 16, true],
  ['In', 9, true],
  ['Out', 9, true],
  ['Leave type', 20, true],
  ['Half day', 10, true],
  ['Remarks', 34, true],
];

/** Status text → [fill, font] for the colour rules. */
const STATUS_COLOURS: [string, string, string][] = [
  ['Present', 'FFE2F0D9', 'FF375623'],
  ['On duty', 'FFE2F0D9', 'FF375623'],
  ['Half day', 'FFFFF2CC', 'FF7F6000'],
  ['Permission', 'FFFFF2CC', 'FF7F6000'],
  ['Leave', 'FFDDEBF7', 'FF1F4E78'],
  ['Absent', 'FFF8D7DA', 'FF9C0006'],
  ['Loss of pay', 'FFF8D7DA', 'FF9C0006'],
  ['Missing punch', 'FFFCE4D6', 'FF843C0C'],
  ['Weekly off', 'FFE7E6E6', 'FF595959'],
  ['Holiday', 'FFE7E6E6', 'FF595959'],
];

const toDate = (iso: string) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
/** 'HH:MM' → Excel day fraction, so typing 9:30 and a pre-filled 09:30 are the same kind of cell. */
const toTime = (hhmm: string | null | undefined): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? '');
  return m ? (Number(m[1]) * 60 + Number(m[2])) / 1440 : null;
};

export async function buildStyledAttendanceSheet(
  rows: TemplateRowIn[],
  leaveTypes: string[],
  heading: string,
  shifts: string[] = [],
): Promise<ExcelJS.Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'HRMS';
  const last = rows.length + 1;

  const ws = wb.addWorksheet('Attendance', {
    properties: { tabColor: { argb: ACCENT } },
    views: [{ state: 'frozen', xSplit: 2, ySplit: 1, showGridLines: false }],
  });
  COLUMNS.forEach(([, w], i) => (ws.getColumn(i + 1).width = w));

  const head = ws.getRow(1);
  head.height = 30;
  COLUMNS.forEach(([h, , editable], i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { name: FONT, size: 11, bold: true, color: { argb: WHITE } };
    c.fill = solid(editable ? ACCENT : LOCKED_HEAD);
    c.border = { right: thin(WHITE), bottom: { style: 'medium', color: { argb: editable ? ORANGE : WHITE } } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  // One band per employee: the fixed columns alternate shade, and each employee's
  // first day gets a heavier top rule so a month of rows reads as blocks.
  let band = 0;
  let prev = '';
  rows.forEach((r, i) => {
    const row = ws.getRow(i + 2);
    row.height = 20;
    const firstOfEmployee = r.empId !== prev;
    if (firstOfEmployee) band++;
    prev = r.empId;
    const shade = band % 2 ? LOCKED_A : LOCKED_B;
    const top: Partial<ExcelJS.Border> = firstOfEmployee && i > 0 ? { style: 'medium', color: { argb: ACCENT } } : thin(GRID);

    const values: (string | number | Date | null)[] = [
      r.empId,
      r.name,
      toDate(r.date),
      r.shift ?? null,
      r.status ?? null,
      toTime(r.inTime),
      toTime(r.outTime),
      r.leaveType ?? null,
      null,
      r.remarks ?? null,
    ];
    COLUMNS.forEach(([, , editable], c) => {
      const cell = row.getCell(c + 1);
      cell.value = values[c];
      cell.font = { name: FONT, size: 10, color: { argb: editable ? INK : MUTED }, bold: c === 0 };
      cell.border = { top, left: thin(GRID), bottom: thin(GRID), right: thin(GRID) };
      cell.alignment = { vertical: 'middle', horizontal: c === 1 || c === 9 ? 'left' : 'center', indent: c === 1 || c === 9 ? 1 : 0 };
      if (!editable) cell.fill = solid(shade);
    });
    row.getCell(3).numFmt = 'dd-mm-yyyy';
    row.getCell(6).numFmt = 'hh:mm';
    row.getCell(7).numFmt = 'hh:mm';
  });

  if (rows.length) {
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: last, column: COLUMNS.length } };

    // Status colours (so a month of attendance can be scanned by eye).
    ws.addConditionalFormatting({
      ref: `E2:E${last}`,
      rules: STATUS_COLOURS.map(([text, fill, font], i): ExcelJS.ConditionalFormattingRule => ({
        type: 'cellIs',
        operator: 'equal',
        formulae: [`"${text}"`],
        priority: i + 1,
        style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: fill } }, font: { color: { argb: font }, bold: true } },
      })),
    });

    // Drop-downs. Typing something else is allowed (warning) because the importer
    // also accepts aliases like "WO" / "CL"; the preview flags what it can't read.
    // exceljs keeps validations in ws.dataValidations.model keyed by range; its typings omit it.
    const dv = (ws as unknown as { dataValidations: { model: Record<string, ExcelJS.DataValidation> } }).dataValidations.model;
    dv[`E2:E${last}`] = {
      type: 'list', allowBlank: true, formulae: [`"${STATUS_LABELS.join(',')}"`],
      showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Status', error: 'Pick a status from the list.',
    };
    dv[`I2:I${last}`] = { type: 'list', allowBlank: true, formulae: ['"Yes,No"'] };
    if (leaveTypes.length) {
      dv[`H2:H${last}`] = {
        type: 'list', allowBlank: true, formulae: [`Lists!$A$1:$A$${leaveTypes.length}`],
        showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Leave type', error: 'Pick a leave type from the list.',
      };
    }
    if (shifts.length) {
      dv[`D2:D${last}`] = {
        type: 'list', allowBlank: true, formulae: [`Lists!$B$1:$B$${shifts.length}`],
        showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Shift', error: 'Pick a shift from the Shift master list.',
      };
    }
    dv[`F2:G${last}`] = {
      type: 'time', operator: 'between', allowBlank: true, formulae: [0, 0.999988],
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Time', error: 'Enter a 24-hour time like 09:30.',
    } as unknown as ExcelJS.DataValidation; // 'time' is valid OOXML but missing from exceljs's typings
  }

  ws.pageSetup = {
    orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1',
    margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
  };

  // ── Read me ────────────────────────────────────────────────────────────
  const help = wb.addWorksheet('Read me', {
    properties: { tabColor: { argb: ORANGE } },
    views: [{ showGridLines: false }],
  });
  help.getColumn(1).width = 4;
  help.getColumn(2).width = 22;
  help.getColumn(3).width = 82;
  let r = 1;
  const title = help.getCell(r, 2);
  title.value = `Attendance bulk upload — ${heading}`;
  title.font = { name: FONT, size: 14, bold: true, color: { argb: WHITE } };
  for (const col of [1, 2, 3]) help.getCell(r, col).fill = solid(NAVY);
  help.mergeCells(r, 2, r, 3);
  help.getRow(r).height = 30;
  help.getCell(r, 2).alignment = { vertical: 'middle', indent: 1 };
  r += 2;

  const section = (text: string) => {
    const c = help.getCell(r, 2);
    c.value = text;
    c.font = { name: FONT, size: 11, bold: true, color: { argb: ACCENT } };
    help.getCell(r, 2).border = { bottom: { style: 'medium', color: { argb: ORANGE } } };
    help.getCell(r, 3).border = { bottom: { style: 'medium', color: { argb: ORANGE } } };
    r++;
  };
  const line = (a: string, b: string) => {
    help.getCell(r, 2).value = a;
    help.getCell(r, 2).font = { name: FONT, size: 10, bold: true, color: { argb: INK } };
    help.getCell(r, 2).alignment = { vertical: 'top' };
    help.getCell(r, 3).value = b;
    help.getCell(r, 3).font = { name: FONT, size: 10, color: { argb: INK } };
    help.getCell(r, 3).alignment = { vertical: 'top', wrapText: true };
    help.getRow(r).height = Math.max(18, Math.ceil(b.length / 85) * 16);
    r++;
  };

  section('How to fill the Attendance sheet');
  line('1', 'Grey columns (Emp ID, Name, Date) identify the day. Do not change them.');
  line('2', 'Change Shift, Status, In, Out, Leave type, Half day or Remarks in the blue columns. Leave a row as it is to skip it. A new Shift gives the day that shift and its timing.');
  line('3', 'Times are 24-hour, like 09:30 and 18:30. Present, Half day and On duty with In and Out blank take the employee\'s shift timing.');
  line('4', 'Leave needs a Leave type (pick from the list). Set Half day to Yes for half a day. The leave balance is deducted.');
  line('5', 'Days with an approved leave, or in a frozen month, cannot be changed here.');
  line('6', 'Save the file and upload it back on the same screen. It is checked first; nothing is saved until you press Save.');
  r++;
  section('Statuses');
  STATUS_LABELS.forEach((s) => {
    const colour = STATUS_COLOURS.find((c) => c[0] === s);
    help.getCell(r, 2).value = s;
    help.getCell(r, 2).font = { name: FONT, size: 10, bold: true, color: { argb: colour?.[2] ?? INK } };
    if (colour) help.getCell(r, 2).fill = solid(colour[1]);
    r++;
  });
  r++;
  section('Leave types');
  if (leaveTypes.length) leaveTypes.forEach((t) => { help.getCell(r, 2).value = t; help.getCell(r, 2).font = { name: FONT, size: 10, color: { argb: INK } }; r++; });
  else line('', 'No leave types are set up.');

  // Source list for the Leave type drop-down.
  const lists = wb.addWorksheet('Lists', { state: 'hidden' });
  leaveTypes.forEach((t, i) => (lists.getCell(i + 1, 1).value = t));
  shifts.forEach((t, i) => (lists.getCell(i + 1, 2).value = t));

  return wb.xlsx.writeBuffer();
}

/* ────────────────────────────────────────────────────────── muster format ── */

export interface MusterRowIn {
  empId: string;
  name: string;
  /** Shift name shown in the Shift column (the one most of the month uses). */
  shift?: string | null;
  /** One code per day of the month ('' = nothing saved yet). */
  cells: string[];
  /** Days (1-based) that are this employee's weekly off or a holiday — shaded grey. */
  offDays?: number[];
  remarks?: string | null;
}

/** Code → [fill, font] for the colour rules (same palette as the day-wise sheet). */
const CODE_COLOURS: [string, string, string][] = [
  ['P', 'FFE2F0D9', 'FF375623'],
  ['OD', 'FFE2F0D9', 'FF375623'],
  ['HD', 'FFFFF2CC', 'FF7F6000'],
  ['PR', 'FFFFF2CC', 'FF7F6000'],
  ['A', 'FFF8D7DA', 'FF9C0006'],
  ['LOP', 'FFF8D7DA', 'FF9C0006'],
  ['MP', 'FFFCE4D6', 'FF843C0C'],
  ['WO', 'FFE7E6E6', 'FF595959'],
  ['HO', 'FFE7E6E6', 'FF595959'],
  ['L', 'FFDDEBF7', 'FF1F4E78'],
];
const OFF_SHADE = 'FFEDEDED';
const LEAVE_FILL = 'FFDDEBF7';

/** Excel column letters for a 1-based index. */
const colLetter = (n: number) => {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

/**
 * Muster-format sheet (2026-11-20): one row per employee, a column per day.
 * Row 1 holds the real dates (the importer reads them, so a sheet can't be
 * uploaded into the wrong month), row 2 the weekday. Every day cell has a
 * drop-down of day codes + leave codes from the Leave master, and the Shift
 * column a drop-down from the Shift master — both read fresh for each download.
 */
export async function buildMusterSheet(opts: {
  year: number;
  month: number;
  /** The day columns as YYYY-MM-DD when they are not the calendar month's (salary cycle). */
  dates?: string[];
  heading: string;
  rows: MusterRowIn[];
  statusCodes: { code: string; label: string }[];
  leaves: { full: string; half: string; name: string }[];
  shifts: string[];
}): Promise<ExcelJS.Buffer> {
  const { year, month, heading, rows, statusCodes, leaves, shifts } = opts;
  const days = opts.dates?.length ?? new Date(Date.UTC(year, month, 0)).getUTCDate();
  const FIRST_DAY_COL = 4;
  const lastDayCol = FIRST_DAY_COL + days - 1;
  const remarksCol = lastDayCol + 1;
  const firstData = 3;
  const lastRow = firstData + Math.max(rows.length, 1) - 1;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'HRMS';
  const ws = wb.addWorksheet('Muster', {
    properties: { tabColor: { argb: ACCENT } },
    views: [{ state: 'frozen', xSplit: 3, ySplit: 2, showGridLines: false }],
  });
  ws.getColumn(1).width = 11;
  ws.getColumn(2).width = 24;
  ws.getColumn(3).width = 16;
  for (let c = FIRST_DAY_COL; c <= lastDayCol; c++) ws.getColumn(c).width = 6.2;
  ws.getColumn(remarksCol).width = 30;

  const headCell = (r: number, c: number, value: ExcelJS.CellValue, editable: boolean) => {
    const cell = ws.getCell(r, c);
    cell.value = value;
    cell.font = { name: FONT, size: r === 1 ? 11 : 9, bold: r === 1, color: { argb: WHITE } };
    cell.fill = solid(editable ? ACCENT : LOCKED_HEAD);
    cell.border = { right: thin(WHITE), bottom: r === 2 ? { style: 'medium', color: { argb: editable ? ORANGE : WHITE } } : thin(WHITE) };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  };
  ws.getRow(1).height = 24;
  ws.getRow(2).height = 16;
  headCell(1, 1, 'Emp ID', false);
  headCell(1, 2, 'Name', false);
  headCell(1, 3, 'Shift', true);
  headCell(2, 1, null, false);
  headCell(2, 2, null, false);
  headCell(2, 3, null, true);
  const weekday = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  for (let d = 1; d <= days; d++) {
    const date = opts.dates ? new Date(`${opts.dates[d - 1]}T00:00:00.000Z`) : new Date(Date.UTC(year, month - 1, d));
    headCell(1, FIRST_DAY_COL + d - 1, date, true);
    ws.getCell(1, FIRST_DAY_COL + d - 1).numFmt = 'dd';
    headCell(2, FIRST_DAY_COL + d - 1, weekday[date.getUTCDay()], true);
  }
  headCell(1, remarksCol, 'Remarks', true);
  headCell(2, remarksCol, 'saved on every changed day', true);

  rows.forEach((r, i) => {
    const rowNo = firstData + i;
    const row = ws.getRow(rowNo);
    row.height = 20;
    const shade = i % 2 ? LOCKED_B : LOCKED_A;
    const off = new Set(r.offDays ?? []);
    const put = (c: number, value: ExcelJS.CellValue, locked: boolean, align: 'left' | 'center' = 'center') => {
      const cell = row.getCell(c);
      cell.value = value;
      cell.font = { name: FONT, size: 10, color: { argb: locked ? MUTED : INK }, bold: c === 1 };
      cell.border = { top: thin(GRID), left: thin(GRID), bottom: thin(GRID), right: thin(GRID) };
      cell.alignment = { vertical: 'middle', horizontal: align, indent: align === 'left' ? 1 : 0 };
      if (locked) cell.fill = solid(shade);
    };
    put(1, r.empId, true);
    put(2, r.name, true, 'left');
    put(3, r.shift ?? null, false);
    for (let d = 1; d <= days; d++) {
      put(FIRST_DAY_COL + d - 1, r.cells[d - 1] || null, false);
      if (off.has(d)) row.getCell(FIRST_DAY_COL + d - 1).fill = solid(OFF_SHADE);
    }
    put(remarksCol, r.remarks ?? null, false, 'left');
  });

  const dayRange = `${colLetter(FIRST_DAY_COL)}${firstData}:${colLetter(lastDayCol)}${lastRow}`;
  const codes = [...statusCodes.map((s) => s.code), ...leaves.flatMap((l) => [l.full, l.half])];

  if (rows.length) {
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: lastRow, column: 3 } };
    ws.addConditionalFormatting({
      ref: dayRange,
      rules: [
        ...CODE_COLOURS.map(([text, fill, font], i): ExcelJS.ConditionalFormattingRule => ({
          type: 'cellIs', operator: 'equal', formulae: [`"${text}"`], priority: i + 1,
          style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: fill } }, font: { color: { argb: font }, bold: true } },
        })),
        ...leaves.flatMap((l, i): ExcelJS.ConditionalFormattingRule[] =>
          [l.full, l.half].map((text, j) => ({
            type: 'cellIs', operator: 'equal', formulae: [`"${text}"`], priority: CODE_COLOURS.length + i * 2 + j + 1,
            style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: LEAVE_FILL } }, font: { color: { argb: ACCENT }, bold: true } },
          })),
        ),
      ],
    });
    const dv = (ws as unknown as { dataValidations: { model: Record<string, ExcelJS.DataValidation> } }).dataValidations.model;
    dv[dayRange] = {
      type: 'list', allowBlank: true, formulae: [`Lists!$A$1:$A$${codes.length}`],
      showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Day code', error: 'Pick a code from the list (see Read me).',
    };
    if (shifts.length) {
      dv[`C${firstData}:C${lastRow}`] = {
        type: 'list', allowBlank: true, formulae: [`Lists!$B$1:$B$${shifts.length}`],
        showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Shift', error: 'Pick a shift from the Shift master list.',
      };
    }
  }

  ws.pageSetup = {
    orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:2',
    margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
  };

  // ── Read me ────────────────────────────────────────────────────────────
  const help = wb.addWorksheet('Read me', { properties: { tabColor: { argb: ORANGE } }, views: [{ showGridLines: false }] });
  help.getColumn(1).width = 4;
  help.getColumn(2).width = 16;
  help.getColumn(3).width = 86;
  let r = 1;
  help.getCell(r, 2).value = `Attendance muster upload — ${heading}`;
  help.getCell(r, 2).font = { name: FONT, size: 14, bold: true, color: { argb: WHITE } };
  for (const col of [1, 2, 3]) help.getCell(r, col).fill = solid(NAVY);
  help.mergeCells(r, 2, r, 3);
  help.getRow(r).height = 30;
  help.getCell(r, 2).alignment = { vertical: 'middle', indent: 1 };
  r += 2;
  const section = (text: string) => {
    help.getCell(r, 2).value = text;
    help.getCell(r, 2).font = { name: FONT, size: 11, bold: true, color: { argb: ACCENT } };
    help.getCell(r, 2).border = { bottom: { style: 'medium', color: { argb: ORANGE } } };
    help.getCell(r, 3).border = { bottom: { style: 'medium', color: { argb: ORANGE } } };
    r++;
  };
  const line = (a: string, b: string, fill?: string, font?: string) => {
    help.getCell(r, 2).value = a;
    help.getCell(r, 2).font = { name: FONT, size: 10, bold: true, color: { argb: font ?? INK } };
    if (fill) help.getCell(r, 2).fill = solid(fill);
    help.getCell(r, 2).alignment = { vertical: 'top', horizontal: fill ? 'center' : 'left' };
    help.getCell(r, 3).value = b;
    help.getCell(r, 3).font = { name: FONT, size: 10, color: { argb: INK } };
    help.getCell(r, 3).alignment = { vertical: 'top', wrapText: true };
    help.getRow(r).height = Math.max(18, Math.ceil(b.length / 90) * 16);
    r++;
  };
  section('How to fill the Muster sheet');
  line('1', 'One row per employee, one column per day. Grey columns (Emp ID, Name) and the dates in row 1 identify the cell. Do not change them.');
  line('2', 'Pick a code in a day cell from the drop-down. Copy or drag a cell across a row or down a column to fill many days at once.');
  line('3', 'Leave a cell blank to leave that day as it is. A cell whose code already matches the saved day is skipped, so punches are not re-written.');
  line('4', 'Present (P), Half day (HD) and On duty (OD) take the shift timing. The Shift column (drop-down from the Shift master) is used for the days you change in that row.');
  line('5', 'Leave: pick the leave code (e.g. CL) for a full day or CL/2 for half a day. The balance is deducted. "L" marks a leave already entered; change leave in the Leave screen.');
  line('6', 'Grey day cells are the employee’s weekly off or a holiday. Days with an approved leave, or in a frozen month, cannot be changed here.');
  line('7', 'Remarks (last column) is saved on every day you change in that row.');
  line('8', 'Save the file and upload it on Monthly Attendance. It is checked first; nothing is saved until you press Save.');
  r++;
  section('Day codes');
  for (const s of statusCodes) {
    const colour = CODE_COLOURS.find((c) => c[0] === s.code);
    line(s.code, s.label, colour?.[1], colour?.[2]);
  }
  r++;
  section('Leave codes (from the Leave master)');
  if (leaves.length) for (const l of leaves) line(`${l.full} · ${l.half}`, `${l.name}: full day · half day`, LEAVE_FILL, ACCENT);
  else line('', 'No leave types are set up.');

  const lists = wb.addWorksheet('Lists', { state: 'hidden' });
  codes.forEach((c, i) => (lists.getCell(i + 1, 1).value = c));
  shifts.forEach((s, i) => (lists.getCell(i + 1, 2).value = s));

  return wb.xlsx.writeBuffer();
}
