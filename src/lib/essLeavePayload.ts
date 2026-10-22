/**
 * Body for POST /api/workforce/my-leave from the ESS "Submit Leave Request"
 * form.
 *
 * Comp-Off is the exception: its dates are chosen in a separate calendar
 * dialog that closes after the form is already open, and FormModal only reads
 * initialValues when it opens — so the form's own fromDate/toDate are never
 * set for it. Sending String(undefined) failed the server's date check with a
 * bare "Validation failed". The worked day also travels as the reason, which
 * the comp-off history and the "worked days still available" check match
 * exactly (/^Worked on YYYY-MM-DD$/), so it is never user-editable.
 */

/** The worked day carried in a Comp-Off application's reason, or null when it is not in that exact form. */
export function workedDateFromReason(reason: string | null | undefined): string | null {
  return reason?.match(/^Worked on (\d{4}-\d{2}-\d{2})$/)?.[1] ?? null;
}

type FormValues =Record<string, string | number | boolean | undefined>;

export interface MyLeavePayload {
  leaveMasterId: string;
  fromDate: string;
  toDate: string;
  isHalfDay: boolean;
  reason: string | null;
}

export function buildMyLeavePayload(
  values: FormValues,
  compOff: { typeId: number | undefined; workedDate: string; leaveDate: string }
): MyLeavePayload {
  const leaveMasterId = String(values.leaveMasterId);
  const isCompOff = compOff.typeId !== undefined && leaveMasterId === String(compOff.typeId);

  if (isCompOff) {
    if (!compOff.workedDate || !compOff.leaveDate) {
      throw new Error('Pick the worked day and the comp-off day first.');
    }
    return {
      leaveMasterId,
      fromDate: compOff.leaveDate,
      toDate: compOff.leaveDate,
      isHalfDay: false,
      reason: `Worked on ${compOff.workedDate}`,
    };
  }

  const isHalfDay = Boolean(values.isHalfDay);
  const fromDate = String(values.fromDate);
  return {
    leaveMasterId,
    fromDate,
    toDate: isHalfDay ? fromDate : String(values.toDate),
    isHalfDay,
    reason: values.reason ? String(values.reason) : null,
  };
}
