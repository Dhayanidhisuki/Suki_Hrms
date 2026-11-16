'use client';

/**
 * "Rich table" mode for DataTable — switched on for a whole area (the Reports
 * layout wraps every report in <RichTables>), or per table with
 * `<DataTable richCells />`.
 *
 * In this mode DataTable stripes its rows and, for every cell whose content is
 * plain text (a column with no `render`, or a `render` that returns a string),
 * picks a look from the column itself:
 *   - code columns (Emp ID, UAN, IFSC, application / pass numbers) → CodePill
 *   - people columns (Employee, Name, Candidate, Visitor…)          → PersonCell
 *   - status columns                                               → StatusBadge
 *   - category columns (department, designation, type, unit, bank…) → ValueChip
 *   - anything else                                                → text with the
 *                                                                    search match highlighted
 * Cells a page already renders itself (amounts, dates, badges, links) are left
 * exactly as they are; numeric columns are never touched.
 */

import { createContext, useContext, type ReactNode } from 'react';
import StatusBadge, { statusTone } from './StatusBadge';
import { CodePill, Highlight, PersonCell, ValueChip } from './TableCells';

const RichTablesContext = createContext(false);

export function RichTables({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
  return <RichTablesContext.Provider value={enabled}>{children}</RichTablesContext.Provider>;
}

export function useRichTables() {
  return useContext(RichTablesContext);
}

type Kind = 'code' | 'person' | 'status' | 'category' | 'outline' | 'place' | 'text';

const CODE_KEY = /(employeecode|empcode|oldemployeecode|empid|^code$|uan|uannumber|esinumber|ipnumber|ifsc|ifsccode|accountnumber|accountno|applicationno|gatepassno|gnrno|dcno|glcode|voucher|referencecode|requisitionno|batchno)$/i;
const CODE_LABEL = /^(emp(loyee)? ?id|emp(loyee)? code|code|uan|ifsc|esi no\.?|ip no\.?|account( no\.?| number)?|application no\.?|pass no\.?|gnr no\.?|dc no\.?|gl code|voucher)$/i;
const PERSON_KEY = /^(employeename|employee|candidate|candidatename|visitor|visitorname|trainer|trainername|interviewer|interviewername|host|reportingmanager|manager|managername|approver|requestedby)$/i;
const PERSON_LABEL = /^(employee|employee name|name|candidate|visitor|visitor name|trainer|interviewer|host|manager|reporting manager|approver|person to meet)$/i;
const STATUS = /(status|verification|state|result)$/i;
const OUTLINE = /(designation|grade|level|jobtitle|role)$/i;
const PLACE = /(unit|branch|location|gate|site|checkingate|checkoutgate)$/i;
const CATEGORY = /(department|subdepartment|category|employeetype|type|bank|bankname|leavetype|leavetypename|source|channel|stage|shift|shiftname|gender|mode|course|program|programme|division|costcentre|project|purpose|section|group|structure|reason|exceptiontype|disposition|band)$/i;

function kindOf(key: string, label: unknown): Kind {
  const l = typeof label === 'string' ? label.trim() : '';
  if (CODE_KEY.test(key) || (l && CODE_LABEL.test(l))) return 'code';
  if (PERSON_KEY.test(key) || (l && PERSON_LABEL.test(l))) return 'person';
  if (STATUS.test(key) || /status|verification/i.test(l)) return 'status';
  if (OUTLINE.test(key) || /designation|grade/i.test(l)) return 'outline';
  if (PLACE.test(key) || /unit|branch|gate|location/i.test(l)) return 'place';
  if (CATEGORY.test(key) || /department|type|bank|category|shift|source|stage/i.test(l)) return 'category';
  return 'text';
}

/** Code columns (Emp ID, UAN…) only need the width of their pill — keep them tight. */
export function isCompactColumn(key: string, label: unknown) {
  return kindOf(key, label) === 'code';
}

/** Not employees — never look these names up in the employee directory. */
const NON_EMPLOYEE = /^(candidate|candidatename|visitor|visitorname|trainer|trainername)$/i;
const NON_EMPLOYEE_LABEL = /^(candidate|visitor|visitor name|trainer)$/i;
/** The row's own employee (not a manager / approver named in another column). */
const ROW_EMPLOYEE = /^(employeename|employee|name)$/i;
const ROW_EMPLOYEE_LABEL = /^(employee|employee name|name)$/i;

/** How a person cell finds the employee's profile photo: the row's own id/code for the row's employee, else a unique-name match. */
function personPhotoProps(key: string, label: unknown, row?: Record<string, unknown>) {
  const l = typeof label === 'string' ? label.trim() : '';
  if (NON_EMPLOYEE.test(key) || (l && NON_EMPLOYEE_LABEL.test(l))) return { photo: null };
  if (row && (ROW_EMPLOYEE.test(key) || (l && ROW_EMPLOYEE_LABEL.test(l)))) {
    const code = row.employeeCode ?? row.empCode ?? row.empId;
    const id = row.employeeId;
    return {
      employeeId: typeof id === 'number' ? id : null,
      employeeCode: typeof code === 'string' ? code : null,
      matchByName: true,
    };
  }
  return { matchByName: true };
}

/**
 * Outside rich mode: a plain-text employee name column (Employee / Employee Name /
 * Name, or a manager / approver column) still gets the person's photo next to
 * it. Anything a page renders itself (JSX) is left alone.
 */
export function personPlainCell(key: string, label: unknown, content: ReactNode, query: string | undefined, row?: Record<string, unknown>): ReactNode {
  if (typeof content !== 'string') return content;
  const text = content.trim();
  if (!text || text.length > 60 || EMPTY.has(text.toLowerCase())) return content;
  if (kindOf(key, label) !== 'person') return content;
  const props = personPhotoProps(key, label, row);
  if ('photo' in props) return content; // candidates / visitors: no employee photo
  return <PersonCell name={text} query={query} {...props} />;
}

const EMPTY = new Set(['', '—', '-', '–', 'n/a', 'na', 'null', 'undefined', 'not set', 'none']);
const LOOKS_NUMERIC = /^[\s₹+\-−]*[\d,]+(\.\d+)?\s*%?$/;
const LOOKS_DATE = /^\d{1,4}[-/ ]\w{2,9}[-/ ]\d{1,4}/;

/**
 * Turns a cell's plain content into its rich look. Returns the content
 * unchanged when it isn't plain text or the column shouldn't be badged.
 */
export function richCell(key: string, label: unknown, numeric: boolean | undefined, content: ReactNode, query: string | undefined, row?: Record<string, unknown>): ReactNode {
  if (numeric) return content;
  if (typeof content !== 'string' && typeof content !== 'number') return content;
  const text = String(content);
  if (EMPTY.has(text.trim().toLowerCase())) return <span style={{ color: 'var(--text-muted)' }}>{text.trim() || '—'}</span>;
  const kind = kindOf(key, label);
  switch (kind) {
    case 'code':
      return <CodePill value={text} query={query} />;
    case 'person':
      return text.length <= 60 ? <PersonCell name={text} query={query} {...personPhotoProps(key, label, row)} /> : <Highlight text={text} query={query} />;
    case 'status': {
      // "HOLD · No attendance record…" → badge for the state, reason after it.
      const m = text.match(/^(.{1,24}?)\s*[·—:-]\s+(.+)$/);
      if (m) {
        return (
          <span className="inline-flex items-center gap-1.5">
            <StatusBadge tone={statusTone(m[1])} dot>{m[1]}</StatusBadge>
            <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}><Highlight text={m[2]} query={query} /></span>
          </span>
        );
      }
      return text.length <= 32 ? <StatusBadge tone={statusTone(text)} dot>{text}</StatusBadge> : <Highlight text={text} query={query} />;
    }
    case 'outline':
    case 'place':
    case 'category':
      if (text.length > 40 || LOOKS_NUMERIC.test(text) || LOOKS_DATE.test(text)) return <Highlight text={text} query={query} />;
      return <ValueChip value={text} query={query} variant={kind === 'category' ? 'soft' : 'outline'} icon={kind === 'place' ? 'map-pin' : undefined} />;
    default:
      return <Highlight text={text} query={query} />;
  }
}
