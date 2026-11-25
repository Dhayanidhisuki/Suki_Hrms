/** Cost centre in Add Employee and Bulk Upload. */
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { buildBasicFields, departmentCostCentreId, type OptionList } from '@/lib/employee-form-fields';
import { BASIC_COLUMNS, TEMPLATE_SHEETS, parseImportWorkbook, templateReferenceColumns, type BulkImportMasters } from '@/lib/employee-bulk-import';
import { employeeCreateSchema, basicDetailsSchema } from '@/lib/validations/employee';

const costCentres = [
  { id: 1, code: 'CC001', name: 'Plant One', departmentId: 10 },
  { id: 2, code: 'CC002', name: 'Plant Two', departmentId: 10 },
  { id: 3, code: 'CC003', name: 'Office', departmentId: null },
] as unknown as OptionList;

const one = (id: number, name: string) => [{ id, name, code: name }] as unknown as OptionList;
const masters: BulkImportMasters = {
  companies: one(1, 'Co'), units: [], departments: [{ id: 10, name: 'Production' }, { id: 20, name: 'Sales' }], subDepartments: [],
  designations: one(1, 'Operator'), employeeTypes: one(1, 'Permanent'), categories: [], grades: [], levels: [],
  assetMasters: [], benefitRates: [], costCentres, reportingManagers: [],
};

const basicRow = (over: Record<string, string>) => ({
  'Device ID (Biometric)': '900', 'First Name': 'A', 'Last Name': 'B', Company: 'Co', Department: 'Production', Designation: 'Operator',
  'Employee Type': 'Permanent', 'Join Date (YYYY-MM-DD)': '2026-01-01', ...over,
});
const parse = (row: Record<string, string>) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([row]), 'Basic');
  return parseImportWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), masters, new Set()).rows[0].basic;
};

describe('Add Employee field', () => {
  const names = (cc?: OptionList) => buildBasicFields({ ...masters, subCategories: [], shiftMasters: [], shiftRotationPlans: [], costCentres: cc }).map((f) => f.name);

  it('shows only when cost centres are passed, so the profile Basic tab is unchanged', () => {
    expect(names(costCentres)).toContain('costCentreId');
    expect(names()).not.toContain('costCentreId');
  });

  it('department default is its first cost centre, or none', () => {
    expect(departmentCostCentreId(costCentres, 10)).toBe(1);
    expect(departmentCostCentreId(costCentres, '10')).toBe(1);
    expect(departmentCostCentreId(costCentres, 20)).toBeUndefined();
    expect(departmentCostCentreId(costCentres, undefined)).toBeUndefined();
    expect(departmentCostCentreId(costCentres, '')).toBeUndefined();
  });

  it('is accepted on create only; a cleared field means none', () => {
    const shape = employeeCreateSchema.shape.costCentreId;
    expect(shape.parse(5)).toBe(5);
    expect(shape.parse('')).toBeNull();
    expect(shape.parse(undefined)).toBeUndefined();
    expect(shape.safeParse(-1).success).toBe(false);
    expect('costCentreId' in basicDetailsSchema.shape).toBe(false);
  });
});

describe('Bulk Upload column', () => {
  it('is in the template, the example row still lines up, and the list is offered', () => {
    expect(BASIC_COLUMNS).toContain('Cost Centre');
    for (const s of TEMPLATE_SHEETS) expect([s.name, s.example.length]).toEqual([s.name, s.columns.length]);
    const basic = TEMPLATE_SHEETS.find((s) => s.name === 'Basic')!;
    expect(basic.example[basic.columns.indexOf('Join Date (YYYY-MM-DD)')]).toBe('2025-01-15');
    expect(templateReferenceColumns(masters).find((c) => c[0] === 'Cost Centre')).toEqual(['Cost Centre', 'Plant One', 'Plant Two', 'Office']);
  });

  it('reads a name or a code', () => {
    expect(parse(basicRow({ 'Cost Centre': 'plant two' })).payload?.costCentreId).toBe(2);
    expect(parse(basicRow({ 'Cost Centre': 'CC003' })).payload?.costCentreId).toBe(3);
  });

  it('rejects an unknown one', () => {
    expect(parse(basicRow({ 'Cost Centre': 'Nowhere' })).errors).toContain('Cost Centre "Nowhere" not found or inactive');
  });

  it('blank offers the department default separately, so an existing employee is left as is', () => {
    const blank = parse(basicRow({})).payload;
    expect([blank?.costCentreId, blank?.defaultCostCentreId]).toEqual([undefined, 1]);
    expect(parse(basicRow({ Department: 'Sales' })).payload?.defaultCostCentreId).toBeUndefined();
    expect(parse(basicRow({ 'Cost Centre': 'Office' })).payload?.defaultCostCentreId).toBeUndefined();
  });
});
