import type { FieldDef } from './Field';

/**
 * The one Add-form rule for every record that carries a code: the admin may
 * type their own, or leave it blank and the API assigns the next code in that
 * master's sequence (DEPT001, DEPT002 …). Server side: `resolveCode` in
 * src/lib/recruitment/auto-code.ts.
 */
export const AUTO_CODE_PLACEHOLDER = 'Leave blank to auto-generate';
export const AUTO_CODE_HELP = 'Type a code, or leave blank and the system assigns the next one in sequence.';

export function codeField(overrides: Partial<FieldDef> = {}): FieldDef {
  return {
    name: 'code',
    label: 'Code',
    type: 'text',
    placeholder: AUTO_CODE_PLACEHOLDER,
    helpText: AUTO_CODE_HELP,
    ...overrides,
    required: false,
  };
}
