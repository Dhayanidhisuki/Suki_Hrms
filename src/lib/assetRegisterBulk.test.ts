import { describe, expect, it } from 'vitest';
import { checkBulkRows, parseDateText, parseMoneyText, rowsFromSheet, type BulkContext, type BulkRowIn } from './assetRegisterBulk';

const ctx = (): BulkContext => ({
  masters: [
    { id: 1, code: 'LAPTOP', name: 'Laptop - Windows', isActive: true, make: 'Dell', model: 'Latitude 5440', ram: '16 GB', rom: null, os: 'Windows 11', defaultValue: '55000' },
    { id: 3, code: 'MOU', name: 'Mouse', isActive: true },
    { id: 9, code: 'OLD', name: 'Old Phone', isActive: false },
  ],
  units: [
    { id: 9, name: 'Chennai (HQ)', code: 'SUKI-001' },
    { id: 10, name: 'Hosur (Branch)', code: 'SUKI-002' },
  ],
  employees: [
    { id: 41, codes: ['E041', 'EMP041'], name: 'Hosur Person', isActive: true, unitId: 10 },
    { id: 42, codes: ['E042'], name: 'Chennai Person', isActive: true, unitId: 9 },
    { id: 43, codes: ['E043'], name: 'Gone Person', isActive: false, unitId: 9 },
  ],
  takenTags: ['LAPTOP-0003'],
  itemSerials: [{ serial: 'SN-OLD', tag: 'LAPTOP-0003' }],
  openSerials: [
    { serial: 'SN-WITH-42', employeeId: 42, holder: 'Chennai Person', allocationId: 500, unlinked: true },
    { serial: 'SN-LEGACY-41', employeeId: 41, holder: 'Hosur Person', allocationId: 501, unlinked: true },
  ],
  unlinkedOpen: [
    { id: 500, employeeId: 42, assetMasterId: 1, serialNumber: 'SN-WITH-42' },
    { id: 501, employeeId: 41, assetMasterId: 1, serialNumber: 'SN-LEGACY-41' },
  ],
  today: '2026-12-04',
});

const row = (rowNo: number, r: Omit<BulkRowIn, 'rowNo'>): BulkRowIn => ({ rowNo, ...r });
const check = (...rows: BulkRowIn[]) => checkBulkRows(rows, ctx());

describe('rowsFromSheet', () => {
  it('finds the header row, maps columns by name and skips blank rows', () => {
    const aoa = [
      ['Company letterhead'],
      ['Serial No', 'Asset Type *', 'Location', 'Purchase Date', 'Qty', 'Problems'],
      ['ABC123', 'Mouse', 'Chennai', 46000, 3, 'old note'],
      [null, '', null, null, null],
      [12345678, 'Laptop - Windows', 'Hosur', '05-01-2026', null],
    ];
    const { rows, error } = rowsFromSheet(aoa);
    expect(error).toBeNull();
    expect(rows).toEqual([
      { rowNo: 3, serialNumber: 'ABC123', assetType: 'Mouse', branch: 'Chennai', purchaseDate: '2025-12-09', quantity: '3' },
      { rowNo: 5, serialNumber: '12345678', assetType: 'Laptop - Windows', branch: 'Hosur', purchaseDate: '05-01-2026' },
    ]);
  });
  it('says so when the sheet is not the template', () => {
    expect(rowsFromSheet([['Name', 'Salary']]).error).toMatch(/Asset Type/);
  });
});

describe('value parsing', () => {
  it('reads Indian and ISO dates', () => {
    expect(parseDateText('05-01-2026')).toBe('2026-01-05');
    expect(parseDateText('5/1/2026')).toBe('2026-01-05');
    expect(parseDateText('2026-01-05')).toBe('2026-01-05');
    expect(parseDateText('05-Jan-2026')).toBe('2026-01-05');
    expect(parseDateText('31-02-2026')).toBe('invalid');
    expect(parseDateText('soon')).toBe('invalid');
    expect(parseDateText('')).toBeNull();
  });
  it('reads amounts', () => {
    expect(parseMoneyText('₹ 55,000.50')).toBe(55000.5);
    expect(parseMoneyText('')).toBeNull();
    expect(parseMoneyText('abc')).toBeNaN();
  });
});

describe('checkBulkRows', () => {
  it('adds a stock unit with an automatic tag and specs from the asset type', () => {
    const [r] = check(row(2, { assetType: 'laptop - windows', branch: 'Chennai' }));
    expect(r.problems).toEqual([]);
    expect(r.units).toHaveLength(1);
    expect(r.units[0]).toMatchObject({
      assetMasterId: 1,
      assetTag: 'LAPTOP-0004',
      make: 'Dell',
      model: 'Latitude 5440',
      os: 'Windows 11',
      unitId: 9,
      status: 'IN_STOCK',
      purchaseValue: 55000,
      allocation: null,
    });
    expect(r.branchName).toBe('Chennai (HQ)');
  });

  it('expands Quantity into that many tagged units', () => {
    const [r] = check(row(2, { assetType: 'MOU', branch: 'Hosur (Branch)', quantity: '3' }));
    expect(r.units.map((u) => u.assetTag)).toEqual(['MOU-0001', 'MOU-0002', 'MOU-0003']);
  });

  it('never gives an automatic tag that another row typed', () => {
    const rs = check(row(2, { assetType: 'Mouse', branch: 'Chennai' }), row(3, { assetType: 'Mouse', branch: 'Chennai', assetTag: 'MOU-0001' }));
    expect(rs.map((r) => r.units[0]?.assetTag)).toEqual(['MOU-0002', 'MOU-0001']);
  });

  it('puts an allocated unit in the employee’s branch and creates the allocation', () => {
    const [r] = check(row(2, { assetType: 'Mouse', branch: 'Chennai', allocatedTo: 'emp041', allocatedDate: '01-12-2026' }));
    expect(r.problems).toEqual([]);
    expect(r.warnings[0]).toMatch(/Hosur \(Branch\), where Hosur Person works/);
    expect(r.units[0]).toMatchObject({ unitId: 10, allocation: { employeeId: 41, allocatedDate: '2026-12-01', linkAllocationId: null } });
    expect(r.statusLabel).toBe('With Employee');
  });

  it('links the allocation already on the Assets tab instead of adding a second one', () => {
    const [r] = check(row(2, { assetType: 'Laptop - Windows', allocatedTo: 'E041', serialNumber: 'sn-legacy-41' }));
    expect(r.problems).toEqual([]);
    expect(r.units[0].allocation).toMatchObject({ employeeId: 41, allocatedDate: '2026-12-04', linkAllocationId: 501 });
    expect(r.warnings.join(' ')).toMatch(/no second allocation/);
  });

  it('links only once per legacy allocation', () => {
    const rs = check(row(2, { assetType: 'Laptop - Windows', allocatedTo: 'E042' }), row(3, { assetType: 'Laptop - Windows', allocatedTo: 'E042' }));
    expect(rs[0].units[0].allocation?.linkAllocationId).toBe(500);
    expect(rs[1].units[0].allocation?.linkAllocationId).toBeNull();
  });

  it('stops rows with problems and says why', () => {
    const rs = check(
      row(2, {}),
      row(3, { assetType: 'Printer', branch: 'Chennai' }),
      row(4, { assetType: 'Old Phone', branch: 'Chennai' }),
      row(5, { assetType: 'Mouse', branch: 'Madurai' }),
      row(6, { assetType: 'Mouse' }),
      row(7, { assetType: 'Mouse', branch: 'Chennai', status: 'maybe' }),
      row(8, { assetType: 'Mouse', allocatedTo: 'E999' }),
      row(9, { assetType: 'Mouse', allocatedTo: 'E043' }),
      row(10, { assetType: 'Mouse', allocatedTo: 'E041', status: 'Under Repair' }),
      row(11, { assetType: 'Mouse', branch: 'Chennai', quantity: '2', serialNumber: 'X1' }),
      row(12, { assetType: 'Mouse', branch: 'Chennai', purchaseDate: '31-02-2026', purchaseValue: 'abc' }),
      row(13, { assetType: 'Mouse', branch: 'Chennai', assetTag: 'laptop-0003' }),
      row(14, { assetType: 'Mouse', branch: 'Chennai', serialNumber: 'SN-OLD' }),
      row(15, { assetType: 'Mouse', branch: 'Chennai', serialNumber: 'SN-WITH-42' }),
      row(16, { assetType: 'Mouse', branch: 'Chennai', quantity: '0' }),
    );
    const p = (n: number) => rs.find((r) => r.rowNo === n)!.problems.join(' | ');
    expect(p(2)).toMatch(/Asset Type is empty/);
    expect(p(3)).toMatch(/"Printer" is not in Asset Masters/);
    expect(p(4)).toMatch(/inactive/);
    expect(p(5)).toMatch(/Branch "Madurai" is not one of: Chennai \(HQ\), Hosur \(Branch\)/);
    expect(p(6)).toMatch(/Branch is empty/);
    expect(p(7)).toMatch(/Status "maybe"/);
    expect(p(8)).toMatch(/Emp ID "E999"/);
    expect(p(9)).toMatch(/Gone Person has left/);
    expect(p(10)).toMatch(/leave Status blank/);
    expect(p(11)).toMatch(/Serial Number blank/);
    expect(p(12)).toMatch(/Purchase Date "31-02-2026".*Purchase Value "abc"/);
    expect(p(13)).toMatch(/already in the register/);
    expect(p(14)).toMatch(/already in the register as LAPTOP-0003/);
    expect(p(15)).toMatch(/already with Chennai Person/);
    expect(p(16)).toMatch(/whole number from 1 to 500/);
    expect(rs.every((r) => r.units.length === 0)).toBe(true);
  });

  it('catches the same tag or serial twice in one file', () => {
    const rs = check(
      row(2, { assetType: 'Mouse', branch: 'Chennai', assetTag: 'M-1', serialNumber: 'Z9' }),
      row(3, { assetType: 'Mouse', branch: 'Chennai', assetTag: 'm-1' }),
      row(4, { assetType: 'Mouse', branch: 'Chennai', serialNumber: 'z9' }),
    );
    expect(rs[0].problems).toEqual([]);
    expect(rs[1].problems[0]).toMatch(/repeated \(also row 2\)/);
    expect(rs[2].problems[0]).toMatch(/repeated \(also row 2\)/);
  });
});
