/**
 * Asset register bulk upload (2026-12-04) — the checker shared by the ESS
 * Asset Desk's Bulk Upload and its single "Add Asset" form. Pure: no server
 * imports, so the page can read the sheet and the API can check it with the
 * same code. The data it checks against (asset types, branches, employees,
 * tags and serials in use) is loaded by assetRegister.server.ts.
 *
 * One sheet row = one unit, or `Quantity` identical units without tag, serial
 * or employee (e.g. 20 mice). A row with "Allocated To" also gives the unit to
 * that employee — or, when the employee already has that asset type on their
 * Assets tab without a register unit, links that allocation to the new unit
 * instead of adding a second one.
 */

import { ITEM_STATUSES, STATE_LABEL, nextTags, statusFromText, tagPrefix, type ItemStatus } from './assetRegister';

// ─── Sheet columns ───────────────────────────────────────────────────────────

export const BULK_COLUMNS = [
  { field: 'assetType', header: 'Asset Type *', aliases: ['asset type', 'asset type name', 'type', 'asset'] },
  { field: 'assetTag', header: 'Asset Tag', aliases: ['asset tag', 'tag', 'asset tag no', 'asset no', 'asset code', 'asset id'] },
  { field: 'serialNumber', header: 'Serial Number', aliases: ['serial number', 'serial no', 'serial', 's/n', 'sn'] },
  { field: 'make', header: 'Make', aliases: ['make', 'brand'] },
  { field: 'model', header: 'Model', aliases: ['model'] },
  { field: 'ram', header: 'RAM', aliases: ['ram', 'memory'] },
  { field: 'rom', header: 'ROM / Storage', aliases: ['rom / storage', 'rom', 'storage', 'hdd', 'ssd', 'disk'] },
  { field: 'os', header: 'OS', aliases: ['os', 'operating system'] },
  { field: 'branch', header: 'Branch', aliases: ['branch', 'location', 'unit', 'site', 'branch / unit'] },
  { field: 'status', header: 'Status', aliases: ['status'] },
  { field: 'quantity', header: 'Quantity', aliases: ['quantity', 'qty', 'nos'] },
  { field: 'allocatedTo', header: 'Allocated To (Emp ID)', aliases: ['allocated to (emp id)', 'allocated to', 'emp id', 'employee id', 'employee code', 'emp code', 'issued to'] },
  { field: 'allocatedDate', header: 'Allocated Date', aliases: ['allocated date', 'issue date', 'issued date', 'allocated on'] },
  { field: 'ipAddress', header: 'IP Address', aliases: ['ip address', 'ip'] },
  { field: 'purchaseDate', header: 'Purchase Date', aliases: ['purchase date', 'purchased on', 'date of purchase', 'invoice date'] },
  { field: 'purchaseValue', header: 'Purchase Value', aliases: ['purchase value', 'value', 'asset value', 'cost', 'price', 'amount'] },
  { field: 'vendor', header: 'Vendor', aliases: ['vendor', 'supplier'] },
  { field: 'invoiceNo', header: 'Invoice No', aliases: ['invoice no', 'invoice number', 'invoice', 'bill no'] },
  { field: 'warrantyUntil', header: 'Warranty Until', aliases: ['warranty until', 'warranty', 'warranty end', 'warranty expiry', 'warranty date'] },
  { field: 'notes', header: 'Notes', aliases: ['notes', 'remarks', 'comments', 'note'] },
] as const;

export type BulkField = (typeof BULK_COLUMNS)[number]['field'];
export type BulkRowIn = { rowNo: number } & Partial<Record<BulkField, string>>;

export const PROBLEMS_HEADER = 'Problems';
/** Most units one upload may add (rows × quantity). */
export const MAX_BULK_UNITS = 5000;
export const MAX_QUANTITY = 500;

const DATE_FIELDS: ReadonlySet<BulkField> = new Set(['allocatedDate', 'purchaseDate', 'warrantyUntil']);

const normHeader = (s: unknown) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\.$/, '')
    .trim();

const HEADER_TO_FIELD = new Map<string, BulkField>();
for (const c of BULK_COLUMNS) for (const a of c.aliases) HEADER_TO_FIELD.set(a, c.field);

/** Excel day number (1900 system) → YYYY-MM-DD. */
export function excelSerialToIso(n: number): string | null {
  if (!Number.isFinite(n) || n < 1 || n > 2958465) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000).toISOString().slice(0, 10);
}

function cellText(v: unknown, field: BulkField): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
  if (typeof v === 'number') return DATE_FIELDS.has(field) ? (excelSerialToIso(v) ?? String(v)) : String(v);
  return String(v).trim();
}

/**
 * Rows of the uploaded sheet (as SheetJS gives them with header: 1) → one
 * BulkRowIn per filled row, keyed by field. The header row is the first of
 * the top ten rows with an "Asset Type" cell; columns are matched by header
 * text (a few other names are accepted too), so their order does not matter.
 */
export function rowsFromSheet(aoa: unknown[][]): { rows: BulkRowIn[]; error: string | null } {
  const headerAt = aoa.slice(0, 10).findIndex((r) => Array.isArray(r) && r.some((c) => HEADER_TO_FIELD.get(normHeader(c)) === 'assetType'));
  if (headerAt < 0) return { rows: [], error: 'This is not the asset template: no "Asset Type" column was found in the first rows.' };
  const columns = new Map<number, BulkField>();
  (aoa[headerAt] ?? []).forEach((c, i) => {
    const f = HEADER_TO_FIELD.get(normHeader(c));
    if (f && ![...columns.values()].includes(f)) columns.set(i, f);
  });
  const rows: BulkRowIn[] = [];
  for (let i = headerAt + 1; i < aoa.length; i++) {
    const r = aoa[i];
    if (!Array.isArray(r)) continue;
    const row: BulkRowIn = { rowNo: i + 1 };
    let filled = false;
    for (const [col, field] of columns) {
      const t = cellText(r[col], field);
      if (t) {
        row[field] = t;
        filled = true;
      }
    }
    if (filled) rows.push(row);
  }
  return { rows, error: null };
}

// ─── Value parsing ───────────────────────────────────────────────────────────

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function validIso(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (y < 1990 || y > 2100) return null;
  return dt.toISOString().slice(0, 10);
}

/** YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY, DD-Mon-YYYY or an Excel day number → YYYY-MM-DD; '' → null; anything else → 'invalid'. */
export function parseDateText(v: string | undefined): string | null | 'invalid' {
  const s = (v ?? '').trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return validIso(+m[1], +m[2], +m[3]) ?? 'invalid';
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return validIso(+m[3], +m[2], +m[1]) ?? 'invalid';
  m = /^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{4})$/.exec(s);
  if (m) {
    const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    return month ? (validIso(+m[3], month, +m[1]) ?? 'invalid') : 'invalid';
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) return excelSerialToIso(Number(s)) ?? 'invalid';
  return 'invalid';
}

/** "55,000", "₹ 55000.50" → 55000.5; '' → null; anything else → NaN. */
export function parseMoneyText(v: string | undefined): number | null {
  const s = (v ?? '').replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  if (!s) return null;
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

const key = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// ─── What the check needs ────────────────────────────────────────────────────

export interface BulkMaster {
  id: number;
  code: string;
  name: string;
  isActive: boolean;
  make?: string | null;
  model?: string | null;
  ram?: string | null;
  rom?: string | null;
  os?: string | null;
  defaultValue?: string | number | null;
}

export interface BulkContext {
  masters: BulkMaster[];
  units: { id: number; name: string; code?: string | null }[];
  /** Employees of the company; `codes` = Emp ID and Reference ID. */
  employees: { id: number; codes: string[]; name: string; isActive: boolean; unitId: number | null }[];
  /** Every asset tag already in the company's register. */
  takenTags: string[];
  /** Serials already in the register. */
  itemSerials: { serial: string; tag: string }[];
  /** Serials on open allocations (with whom; unlinked = entered on the Assets tab, no unit). */
  openSerials: { serial: string; employeeId: number; holder: string; allocationId: number; unlinked: boolean }[];
  /** Open allocations with no register unit, which a row for the same employee and type links to. */
  unlinkedOpen: { id: number; employeeId: number; assetMasterId: number; serialNumber: string | null }[];
  /** YYYY-MM-DD, the default Allocated Date. */
  today: string;
}

/** One unit (or `quantity` identical units) as the Add Asset form or a sheet row describes it, ids resolved. */
export interface ItemDraft {
  assetMasterId: number;
  assetTag: string | null;
  serialNumber: string | null;
  make: string | null;
  model: string | null;
  ram: string | null;
  rom: string | null;
  os: string | null;
  unitId: number | null;
  status: ItemStatus;
  quantity: number;
  employeeId: number | null;
  allocatedDate: string | null;
  ipAddress: string | null;
  purchaseDate: string | null;
  purchaseValue: number | null;
  vendor: string | null;
  invoiceNo: string | null;
  warrantyUntil: string | null;
  notes: string | null;
}

export interface PlannedUnit {
  assetMasterId: number;
  assetTag: string;
  serialNumber: string | null;
  make: string | null;
  model: string | null;
  ram: string | null;
  rom: string | null;
  os: string | null;
  unitId: number | null;
  status: ItemStatus;
  purchaseDate: string | null;
  purchaseValue: number | null;
  vendor: string | null;
  invoiceNo: string | null;
  warrantyUntil: string | null;
  notes: string | null;
  /** Give it to this employee — or link their existing allocation (linkAllocationId). */
  allocation: { employeeId: number; allocatedDate: string; ipAddress: string | null; linkAllocationId: number | null } | null;
}

export interface CheckedRow {
  rowNo: number;
  input: BulkRowIn | null;
  problems: string[];
  warnings: string[];
  /** The units this row adds — empty when it has a problem. */
  units: PlannedUnit[];
  assetTypeName: string;
  branchName: string;
  holderName: string | null;
  statusLabel: string;
}

const LIMITS: Partial<Record<BulkField, [string, number]>> = {
  assetTag: ['Asset Tag', 30],
  serialNumber: ['Serial Number', 50],
  make: ['Make', 50],
  model: ['Model', 100],
  ram: ['RAM', 30],
  rom: ['ROM / Storage', 30],
  os: ['OS', 50],
  ipAddress: ['IP Address', 45],
  vendor: ['Vendor', 100],
  invoiceNo: ['Invoice No', 50],
  notes: ['Notes', 500],
};

function findUnit(ctx: BulkContext, text: string) {
  const k = key(text);
  const exact = ctx.units.filter((u) => key(u.name) === k || (u.code && key(u.code) === k));
  if (exact.length === 1) return exact[0];
  const partial = ctx.units.filter((u) => key(u.name).startsWith(k) || key(u.name).includes(k));
  return partial.length === 1 ? partial[0] : null;
}

/** A sheet row → a draft with ids, or the problems that stop it. */
function resolveRow(row: BulkRowIn, ctx: BulkContext): { draft: ItemDraft | null; problems: string[]; warnings: string[] } {
  const problems: string[] = [];
  const warnings: string[] = [];
  const text = (f: BulkField) => {
    const v = (row[f] ?? '').trim();
    const limit = LIMITS[f];
    if (limit && v.length > limit[1]) problems.push(`${limit[0]} is longer than ${limit[1]} characters.`);
    return v || null;
  };

  const typeText = (row.assetType ?? '').trim();
  let assetMasterId = 0;
  if (!typeText) problems.push('Asset Type is empty.');
  else {
    const m = ctx.masters.find((x) => key(x.name) === key(typeText)) ?? ctx.masters.find((x) => key(x.code) === key(typeText));
    if (!m) problems.push(`Asset Type "${typeText}" is not in Asset Masters.`);
    else if (!m.isActive) problems.push(`Asset Type "${m.name}" is inactive in Asset Masters.`);
    else assetMasterId = m.id;
  }

  let unitId: number | null = null;
  const branchText = (row.branch ?? '').trim();
  if (branchText) {
    const u = findUnit(ctx, branchText);
    if (!u) problems.push(`Branch "${branchText}" is not one of: ${ctx.units.map((x) => x.name).join(', ') || 'no branches set up'}.`);
    else unitId = u.id;
  }

  let status: ItemStatus = 'IN_STOCK';
  const statusText = (row.status ?? '').trim();
  if (statusText) {
    const s = statusFromText(statusText);
    if (!s) problems.push(`Status "${statusText}" is not one of: ${ITEM_STATUSES.map((x) => x.label).join(', ')}.`);
    else status = s;
  }

  let quantity = 1;
  const qtyText = (row.quantity ?? '').trim();
  if (qtyText) {
    const q = Number(qtyText);
    if (!Number.isInteger(q) || q < 1 || q > MAX_QUANTITY) problems.push(`Quantity must be a whole number from 1 to ${MAX_QUANTITY}.`);
    else quantity = q;
  }

  let employeeId: number | null = null;
  const empText = (row.allocatedTo ?? '').trim();
  if (empText) {
    const e = ctx.employees.find((x) => x.codes.some((c) => key(c) === key(empText)));
    if (!e) problems.push(`Emp ID "${empText}" is not an employee of this company.`);
    else employeeId = e.id;
  }

  const date = (f: BulkField, label: string) => {
    const d = parseDateText(row[f]);
    if (d === 'invalid') {
      problems.push(`${label} "${row[f]}" is not a date (use DD-MM-YYYY).`);
      return null;
    }
    return d;
  };
  const allocatedDate = date('allocatedDate', 'Allocated Date');
  const purchaseDate = date('purchaseDate', 'Purchase Date');
  const warrantyUntil = date('warrantyUntil', 'Warranty Until');
  if (allocatedDate && !employeeId && !problems.length) warnings.push('Allocated Date is ignored: no "Allocated To" Emp ID.');

  const purchaseValue = parseMoneyText(row.purchaseValue);
  if (Number.isNaN(purchaseValue)) problems.push(`Purchase Value "${row.purchaseValue}" is not an amount.`);

  const draft: ItemDraft = {
    assetMasterId,
    assetTag: text('assetTag'),
    serialNumber: text('serialNumber'),
    make: text('make'),
    model: text('model'),
    ram: text('ram'),
    rom: text('rom'),
    os: text('os'),
    unitId,
    status,
    quantity,
    employeeId,
    allocatedDate,
    ipAddress: text('ipAddress'),
    purchaseDate,
    purchaseValue: Number.isNaN(purchaseValue) ? null : purchaseValue,
    vendor: text('vendor'),
    invoiceNo: text('invoiceNo'),
    warrantyUntil,
    notes: text('notes'),
  };
  return { draft: problems.length ? null : draft, problems, warnings };
}

export interface DraftIn {
  rowNo: number;
  input: BulkRowIn | null;
  draft: ItemDraft | null;
  problems: string[];
  warnings: string[];
}

/**
 * The checks across rows and against the register: tags and serials unique
 * (in the file and the company), serial not with someone else, an employee's
 * asset must be In Stock, a branch for stock, quantity rules — then fills
 * blank specs from the asset type, links legacy allocations and gives blank
 * tags the next free "<TYPE CODE>-0001" (never one another row typed).
 */
export function planDrafts(drafts: DraftIn[], ctx: BulkContext): CheckedRow[] {
  const masters = new Map(ctx.masters.map((m) => [m.id, m]));
  const units = new Map(ctx.units.map((u) => [u.id, u]));
  const employees = new Map(ctx.employees.map((e) => [e.id, e]));
  const takenTags = new Set(ctx.takenTags.map((t) => t.toUpperCase()));
  const itemSerial = new Map(ctx.itemSerials.map((s) => [key(s.serial), s.tag]));
  const openSerial = new Map(ctx.openSerials.map((s) => [key(s.serial), s]));
  const tagRow = new Map<string, number>();
  const serialRow = new Map<string, number>();
  const usedLinks = new Set<number>();

  // Tags typed anywhere in the file are kept out of the automatic ones.
  const typedTags = new Set<string>();
  for (const d of drafts) if (d.draft?.assetTag) typedTags.add(d.draft.assetTag.toUpperCase());

  const out: CheckedRow[] = [];
  const pending: { row: CheckedRow; draft: ItemDraft; master: BulkMaster; link: number | null; branchId: number | null }[] = [];

  for (const d of drafts) {
    const problems = [...d.problems];
    const warnings = [...d.warnings];
    const row: CheckedRow = {
      rowNo: d.rowNo,
      input: d.input,
      problems,
      warnings,
      units: [],
      assetTypeName: d.input?.assetType ?? '',
      branchName: d.input?.branch ?? '',
      holderName: null,
      statusLabel: '',
    };
    out.push(row);
    const draft = d.draft;
    if (!draft || problems.length) continue;

    const master = masters.get(draft.assetMasterId);
    if (!master) problems.push('Pick an Asset Type from Asset Masters.');
    else if (!master.isActive) problems.push(`Asset Type "${master.name}" is inactive in Asset Masters.`);
    if (draft.unitId != null && !units.has(draft.unitId)) problems.push('That branch is not a branch of this company.');

    const emp = draft.employeeId != null ? employees.get(draft.employeeId) : undefined;
    if (draft.employeeId != null && !emp) problems.push('That employee is not in this company.');
    if (emp && !emp.isActive) problems.push(`${emp.name} has left (inactive) — an asset cannot be given to them.`);
    if (emp && draft.status !== 'IN_STOCK') {
      problems.push(`An asset given to an employee is "With Employee" — leave Status blank (it says ${STATE_LABEL[draft.status]}).`);
    }

    if (draft.quantity > 1) {
      if (draft.assetTag) problems.push('Quantity above 1 needs Asset Tag blank (each unit gets its own tag).');
      if (draft.serialNumber) problems.push('Quantity above 1 needs Serial Number blank (one row per serial).');
      if (emp) problems.push('Quantity above 1 cannot be given to an employee — one row per unit.');
    }

    let branchId = draft.unitId;
    if (emp) {
      if (emp.unitId != null) {
        if (draft.unitId != null && draft.unitId !== emp.unitId) {
          warnings.push(`Branch set to ${units.get(emp.unitId)?.name ?? 'the employee’s branch'}, where ${emp.name} works.`);
        }
        branchId = emp.unitId;
      }
    } else if (branchId == null && ctx.units.length > 0) {
      problems.push('Branch is empty — pick where this asset is kept.');
    }

    if (draft.assetTag) {
      const t = draft.assetTag.toUpperCase();
      const seen = tagRow.get(t);
      if (takenTags.has(t)) problems.push(`Asset Tag "${draft.assetTag}" is already in the register.`);
      else if (seen !== undefined) problems.push(`Asset Tag "${draft.assetTag}" is repeated (also row ${seen}).`);
      tagRow.set(t, d.rowNo);
    }

    let link: number | null = null;
    if (draft.serialNumber) {
      const s = key(draft.serialNumber);
      const seen = serialRow.get(s);
      const inRegister = itemSerial.get(s);
      const open = openSerial.get(s);
      if (inRegister) problems.push(`Serial "${draft.serialNumber}" is already in the register as ${inRegister}.`);
      else if (seen !== undefined) problems.push(`Serial "${draft.serialNumber}" is repeated (also row ${seen}).`);
      else if (open && !(emp && open.employeeId === emp.id && open.unlinked)) {
        problems.push(`Serial "${draft.serialNumber}" is already with ${open.holder}.`);
      }
      serialRow.set(s, d.rowNo);
    }

    if (emp && master && !problems.length) {
      const mine = ctx.unlinkedOpen.filter((a) => a.employeeId === emp.id && a.assetMasterId === master.id && !usedLinks.has(a.id));
      const match = draft.serialNumber
        ? (mine.find((a) => key(a.serialNumber) === key(draft.serialNumber)) ?? mine.find((a) => !a.serialNumber))
        : mine[0];
      if (match) {
        link = match.id;
        usedLinks.add(match.id);
        warnings.push(`Linked to the ${master.name} already on ${emp.name}'s Assets tab — no second allocation.`);
      }
    }

    row.assetTypeName = master?.name ?? row.assetTypeName;
    row.branchName = branchId != null ? (units.get(branchId)?.name ?? '') : '';
    row.holderName = emp?.name ?? null;
    row.statusLabel = emp ? STATE_LABEL.WITH_EMPLOYEE : STATE_LABEL[draft.status];
    if (!problems.length && master) pending.push({ row, draft, master, link, branchId });
  }

  // Automatic tags, in file order, after every typed tag is known.
  const allTaken = new Set([...takenTags, ...typedTags]);
  for (const { row, draft, master, link, branchId } of pending) {
    const tags = draft.assetTag ? [draft.assetTag] : nextTags(tagPrefix(master.code), allTaken, draft.quantity);
    for (const t of tags) allTaken.add(t.toUpperCase());
    const value = draft.purchaseValue ?? (master.defaultValue === null || master.defaultValue === undefined || master.defaultValue === '' ? null : Number(master.defaultValue));
    row.units = tags.map((assetTag) => ({
      assetMasterId: master.id,
      assetTag,
      serialNumber: draft.serialNumber,
      make: draft.make ?? (master.make || null),
      model: draft.model ?? (master.model || null),
      ram: draft.ram ?? (master.ram || null),
      rom: draft.rom ?? (master.rom || null),
      os: draft.os ?? (master.os || null),
      unitId: branchId,
      status: draft.status,
      purchaseDate: draft.purchaseDate,
      purchaseValue: value !== null && Number.isFinite(value) ? value : null,
      vendor: draft.vendor,
      invoiceNo: draft.invoiceNo,
      warrantyUntil: draft.warrantyUntil,
      notes: draft.notes,
      allocation:
        draft.employeeId != null
          ? { employeeId: draft.employeeId, allocatedDate: draft.allocatedDate ?? ctx.today, ipAddress: draft.ipAddress, linkAllocationId: link }
          : null,
    }));
  }
  return out;
}

/** Sheet rows → checked rows (see planDrafts). */
export function checkBulkRows(rows: BulkRowIn[], ctx: BulkContext): CheckedRow[] {
  return planDrafts(
    rows.map((row) => ({ rowNo: row.rowNo, input: row, ...resolveRow(row, ctx) })),
    ctx,
  );
}
