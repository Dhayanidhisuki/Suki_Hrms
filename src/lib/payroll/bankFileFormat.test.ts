import { describe, expect, it } from 'vitest';
import { bankFileExt, bankFooter, bankLine, bankRow, columnMappingProblem, parseBankColumns } from './bankFileFormat';

const values = { employeeCode: 'E1', employeeName: 'Asha, K', accountNumber: '00123', ifscCode: 'SBIN0001', netSalary: '1000.00', paymentDate: '30/11/2026' };

describe('bank file columns', () => {
  it('fills the account number for the spellings saved templates use', () => {
    const cols = parseBankColumns('[{"field":"bankAccountNo"},{"field":"ifsc"},{"field":"amount"}]');
    if ('error' in cols) throw new Error(cols.error);
    expect(bankRow(cols.columns, values)).toEqual(['00123', 'SBIN0001', '1000.00']);
  });

  it('a constant wins, a blank constant falls back to the field', () => {
    const cols = parseBankColumns('[{"field":"paymentType","value":"NEFT"},{"field":"paymentDate","value":""},{"field":"paymentRefNo","value":""}]');
    if ('error' in cols) throw new Error(cols.error);
    expect(bankRow(cols.columns, values)).toEqual(['NEFT', '30/11/2026', '']);
  });

  it('says what is wrong with a mapping', () => {
    expect(columnMappingProblem('not json')).toMatch(/not valid JSON/);
    expect(columnMappingProblem('[]')).toMatch(/at least one/);
    expect(columnMappingProblem('[{"label":"x"}]')).toMatch(/no field/);
    expect(columnMappingProblem('[{"field":"salry"}]')).toMatch(/"salry" is not a known field/);
    expect(columnMappingProblem('[{"field":"constructor"}]')).toMatch(/not a known field/);
    expect(columnMappingProblem('[{"field":"clientCode","value":"KUN"},{"field":"netSalary"}]')).toBeNull();
  });
});

describe('bank file rows', () => {
  it('quotes a CSV cell holding the separator, keeps TXT separators clean', () => {
    const cells = ['E1', 'Asha, K', '"x"'];
    expect(bankLine(cells, [], 'CSV', ',')).toBe('E1,"Asha, K","""x"""');
    expect(bankLine(['E1', 'A|B'], [], 'TXT', '|')).toBe('E1|A B');
  });

  it('pads and cuts fixed width columns', () => {
    const cols = [{ field: 'a', width: 6 }, { field: 'b', width: 8, pad: 'left' as const }];
    expect(bankLine(['Abcdefgh', '1000.00'], cols, 'FIXED_WIDTH', ',')).toBe('Abcdef 1000.00');
  });

  it('fills the footer in either brace style', () => {
    expect(bankFooter('TOTAL|{{count}}|{{sum}}', 3, 12.5)).toBe('TOTAL|3|12.50');
    expect(bankFooter('TOTAL|{count}|{total}', 3, 12.5)).toBe('TOTAL|3|12.50');
  });

  it('names the file by its format', () => {
    expect([bankFileExt('CSV'), bankFileExt('TXT'), bankFileExt('FIXED_WIDTH'), bankFileExt('XLSX')]).toEqual(['csv', 'txt', 'txt', 'xlsx']);
  });
});
