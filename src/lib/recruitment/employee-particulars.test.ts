import { describe, expect, it } from 'vitest';
import { employeeParticulars } from './employee-particulars';

describe('employeeParticulars', () => {
  it('takes father name and addresses from the Joining Form when the detail record has none', () => {
    const p = employeeParticulars(null, {
      fatherName: ' Sankar TK ', permanentAddress: '17/184 Jayanagar', communicationAddress: '17/184 Jayanagar', gender: 'Male',
    });
    expect(p).toMatchObject({ fatherName: 'Sankar TK', permanentAddress: '17/184 Jayanagar', communicationAddress: '17/184 Jayanagar', gender: 'Male' });
  });

  it('prefers the detail record, and skips blank values', () => {
    const p = employeeParticulars(
      { gender: 'Female', permanentAddress: '  ', religion: '' },
      { gender: 'Male', permanentAddress: 'From the form', religion: 'Hindu' },
    );
    expect(p.gender).toBe('Female');
    expect(p.permanentAddress).toBe('From the form');
    expect(p.religion).toBe('Hindu');
  });

  it('nothing on file gives nulls, and long values fit the Employee Master columns', () => {
    expect(employeeParticulars(undefined, undefined)).toEqual({
      fatherName: null, gender: null, bloodGroup: null, maritalStatus: null, nationality: null, religion: null,
      permanentAddress: null, communicationAddress: null,
    });
    const long = employeeParticulars(null, { fatherName: 'x'.repeat(150), permanentAddress: 'y'.repeat(300) });
    expect(long.fatherName).toHaveLength(100);
    expect(long.permanentAddress).toHaveLength(200);
  });
});
