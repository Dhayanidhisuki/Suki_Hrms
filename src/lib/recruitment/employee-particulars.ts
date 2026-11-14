/**
 * The candidate's own particulars carried into Employee Master when they are
 * converted to an employee. HR records them in two places — the candidate's
 * detail record and the Joining Form — so each value is taken from the detail
 * record, else from the Joining Form. Father's name is only on the Joining Form.
 */

type Text = string | null | undefined;

export interface CandidateDetailParticulars {
  gender?: Text; bloodGroup?: Text; maritalStatus?: Text; nationality?: Text; religion?: Text;
  permanentAddress?: Text; communicationAddress?: Text;
}
export interface JoiningFormParticulars extends CandidateDetailParticulars { fatherName?: Text }

const first = (...vals: Text[]): string | null => {
  for (const v of vals) if (v != null && v.trim()) return v.trim();
  return null;
};
const cap = (v: string | null, max: number) => (v == null ? null : v.slice(0, max));

export function employeeParticulars(detail: CandidateDetailParticulars | null | undefined, form: JoiningFormParticulars | null | undefined) {
  return {
    fatherName: cap(first(form?.fatherName), 100),
    gender: first(detail?.gender, form?.gender),
    bloodGroup: first(detail?.bloodGroup, form?.bloodGroup),
    maritalStatus: first(detail?.maritalStatus, form?.maritalStatus),
    nationality: first(detail?.nationality, form?.nationality),
    religion: first(detail?.religion, form?.religion),
    // Free text; Employee Master's address line 1 holds 200 characters.
    permanentAddress: cap(first(detail?.permanentAddress, form?.permanentAddress), 200),
    communicationAddress: cap(first(detail?.communicationAddress, form?.communicationAddress), 200),
  };
}
