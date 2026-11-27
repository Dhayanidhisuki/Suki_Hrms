/**
 * Recruitment Setup tabs. Each tab is a list of sections; each section is one
 * existing master and its existing API (no new endpoints). To add a master,
 * add a SectionConfig to a tab (or a new TabConfig) — see
 * docs/RECRUITMENT_SETUP.md.
 */

import type { FieldDef, FieldOption } from '@/components/ui';
import InterviewProcessManager from '@/components/recruitment/InterviewProcessManager';
import type { KeyedRow, OptionMap, Row, SectionConfig, TabConfig } from './types';

// ─── helpers ────────────────────────────────────────────────────────────────

const active = (rows: Row[]) => rows.filter((r) => r.isActive);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const list = (values: string[]): FieldOption[] => values.map((v) => ({ value: v, label: v }));

/** "A → B → C → …" from the first few active rows, in order. */
const chain = (rows: Row[], name: string, order?: string, max = 4) => {
  const list = active(rows).sort((a, b) => (order ? Number(a[order] ?? 0) - Number(b[order] ?? 0) : 0)).map((r) => String(r[name] ?? ''));
  return list.length ? list.slice(0, max).join(' → ') + (list.length > max ? ' → …' : '') : 'None active yet';
};
/** "Online 3 · Physical 1" — active rows counted by one field. */
const tally = (rows: Row[], field: string) => {
  const m = new Map<string, number>();
  active(rows).forEach((r) => m.set(String(r[field] ?? 'Other'), (m.get(String(r[field] ?? 'Other')) ?? 0) + 1));
  return [...m].map(([k, n]) => `${k} ${n}`).join(' · ') || 'None active yet';
};
const activeOf = (rows: Row[], extra?: string) => `${active(rows).length} active${extra ? ` · ${extra}` : ''}`;

async function json(url: string): Promise<Record<string, unknown>[]> {
  try {
    const res = await fetch(url);
    if (!res.ok) return [];
    const j = (await res.json()) as unknown;
    if (Array.isArray(j)) return j as Record<string, unknown>[];
    const d = (j as { data?: unknown }).data;
    return Array.isArray(d) ? (d as Record<string, unknown>[]) : [];
  } catch {
    return [];
  }
}

const orgOptions = (table: string, byName = false) => async (): Promise<FieldOption[]> =>
  (await json(`/api/org-options?table=${table}`)).map((r) => ({ value: byName ? String(r.name) : Number(r.id), label: String(r.name) }));

/** Next free code with this prefix, skipping `attempt` numbers (a removed record may hold one). */
const nextCode = (rows: Row[], field: string, prefix: string, attempt: number) => {
  const re = new RegExp(`^${prefix}(\\d+)$`);
  const max = rows.reduce((m, r) => {
    const hit = re.exec(String(r[field] ?? ''));
    return hit ? Math.max(m, Number(hit[1])) : m;
  }, 0);
  return { [field]: `${prefix}${String(max + 1 + attempt).padStart(3, '0')}` };
};

// ─── SLA: one row per recruitment status, grouped by stage ───────────────────

/**
 * Status stage category → the group it shows under. One place for the
 * mapping; any category not listed here shows under "Other" so no status
 * goes missing.
 */
export const SLA_STAGE_GROUPS: Record<string, string> = {
  Screening: 'Screening',
  Interview: 'Interview',
  Offer: 'Offer',
  Joining: 'Joining',
};
export const SLA_GROUP_ORDER = ['Screening', 'Interview', 'Offer', 'Joining', 'Other'];
export const slaGroupOf = (category: unknown) => SLA_STAGE_GROUPS[String(category ?? '')] ?? 'Other';

async function loadSlaStages(): Promise<KeyedRow[]> {
  const rows = await json('/api/masters/recruitment-status?limit=500');
  return rows
    .filter((r) => r.isActive && !r.isTerminal)
    .sort((a, b) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0))
    .map((r) => ({ key: String(r.statusCode), label: String(r.statusName), group: slaGroupOf(r.stageCategory) }));
}

const slaSection: SectionConfig = {
  key: 'sla',
  shortTitle: 'Stage SLAs',
  summaryLine: (rows) => `${active(rows).length} statuses have an SLA`,
  title: 'Stage SLAs',
  description: 'Days a candidate may stay in each status before the dashboard flags a breach. Leave blank for no SLA.',
  noun: 'SLA',
  nounPlural: 'SLAs',
  api: '/api/masters/sla-configs',
  layout: 'keyed',
  nameField: 'stageName',
  keyedRows: {
    load: loadSlaStages,
    keyField: 'stageCode',
    toRecord: (k) => ({ stageCode: k.key, stageName: k.label, isActive: true }),
    clearDeactivates: 'slaDays',
  },
  columns: [
    {
      key: 'slaDays', label: 'SLA', editor: 'number', min: 0, max: 365, suffix: 'days', width: 'w-32', placeholder: '—',
      validate: (v) => (v === '' || v === null || v === undefined ? null : !Number.isInteger(Number(v)) || Number(v) < 0 ? 'Enter whole days, 0 or more' : Number(v) > 365 ? 'Keep it to 365 days or fewer' : null),
    },
    { key: 'escalationRole', label: 'Escalate to', editor: 'text', placeholder: 'e.g. HR Admin', width: 'w-40', hideOnMobile: true },
  ],
  emptyState: { title: 'No recruitment statuses found', description: 'Add statuses in Masters > Recruitment Status first; each one gets an SLA row here.' },
};

// ─── Sourcing channels: chips ───────────────────────────────────────────────

const CHANNEL_TYPES = ['Job Portal', 'Referral', 'Consultant', 'Campus', 'Social Media', 'Direct', 'Agency', 'Online', 'Other'];

const channelFields: FieldDef[] = [
  { name: 'channelName', label: 'Channel name', type: 'text', required: true, maxLength: 100, placeholder: 'e.g. Naukri.com', span: 'full' },
  { name: 'channelType', label: 'Channel type', type: 'select', required: true, options: list(CHANNEL_TYPES) },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  { name: 'notes', label: 'Notes', type: 'textarea', maxLength: 500 },
];

const sourcingSection: SectionConfig = {
  key: 'channels',
  shortTitle: 'Channels',
  summaryLine: (rows) => chain(rows, 'channelName', undefined, 5).replace(/ → /g, ', '),
  title: 'Sourcing channels',
  description: 'Where candidates come from. Used by the pipeline source filter and the source-wise report.',
  noun: 'channel',
  nounPlural: 'channels',
  api: '/api/masters/sourcing-channels',
  layout: 'chips',
  nameField: 'channelName',
  codeField: 'channelCode',
  columns: [],
  fields: channelFields,
  inlineAdd: { field: 'channelName', placeholder: 'Add a channel, press Enter', picker: { field: 'channelType', label: 'Type', options: 'channelType' } },
  allowDelete: true,
  emptyState: { title: 'No sourcing channels yet', description: 'Type a channel name below, for example Job portal or Referral.' },
  optionLoaders: { channelType: async () => list(CHANNEL_TYPES) },
};

// ─── Interview rounds: ordered ──────────────────────────────────────────────

const roundFields: FieldDef[] = [
  { name: 'levelName', label: 'Round name', type: 'text', required: true, maxLength: 100, placeholder: 'e.g. Technical round', span: 'full' },
  { name: 'interviewTypeId', label: 'Panel type', type: 'select', required: true, options: [], helpText: 'From Interview Types' },
  { name: 'minPassingScore', label: 'Pass score', type: 'number', min: 0, max: 100, step: '0.01', helpText: 'Minimum score out of 100 to clear the round' },
  { name: 'maxAttempts', label: 'Maximum attempts', type: 'number', min: 1 },
  { name: 'mandatory', label: 'Mandatory', type: 'checkbox', defaultValue: true },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  { name: 'description', label: 'Description', type: 'textarea', maxLength: 500 },
];

/** First active interview type whose name contains `word`, else the first one. */
const typeLike = (opts: OptionMap, word: string) => {
  const list = opts.interviewType ?? [];
  return (list.find((o) => o.label.toLowerCase().includes(word)) ?? list[0])?.value;
};

const roundsSection: SectionConfig = {
  key: 'rounds',
  shortTitle: 'Rounds',
  summaryLine: (rows) => chain(rows, 'levelName', 'sequenceNo'),
  title: 'Interview rounds',
  description: 'Rounds in the order candidates take them. Drag to reorder, or use the arrows.',
  noun: 'round',
  nounPlural: 'rounds',
  api: '/api/masters/interview-levels',
  layout: 'ordered',
  nameField: 'levelName',
  codeField: 'levelCode',
  orderField: 'sequenceNo',
  generateCode: (rows, attempt) => nextCode(rows, 'levelCode', 'LVL', attempt),
  createDefaults: (rows) => ({ sequenceNo: rows.reduce((m, r) => Math.max(m, Number(r.sequenceNo ?? 0)), 0) + 1, mandatory: true, isActive: true }),
  columns: [
    { key: 'levelName', label: 'Round name', editor: 'text', validate: (v) => (String(v ?? '').trim() ? null : 'Enter a round name') },
    { key: 'interviewTypeId', label: 'Panel type', editor: 'select', options: 'interviewType', width: 'w-48', hideOnMobile: true },
    {
      key: 'minPassingScore', label: 'Pass score', editor: 'number', min: 0, max: 100, suffix: '/ 100', width: 'w-36', placeholder: '—', hideOnMobile: true,
      validate: (v) => (v === '' || v === null || v === undefined ? null : Number(v) < 0 || Number(v) > 100 ? 'Use 0 to 100' : null),
    },
    { key: 'mandatory', label: 'Required', editor: 'toggle', toggleLabels: ['Mandatory', 'Optional'], width: 'w-36' },
    { key: 'isActive', label: 'In use', editor: 'toggle', width: 'w-20' },
  ],
  fields: roundFields,
  emptyState: {
    title: 'Add your first interview round',
    description: 'Start from a common round or build your own.',
    starters: [
      { label: 'Technical', values: (o) => ({ levelName: 'Technical round', interviewTypeId: typeLike(o, 'technical') }) },
      { label: 'HR', values: (o) => ({ levelName: 'HR round', interviewTypeId: typeLike(o, 'hr') }) },
      { label: 'Managerial', values: (o) => ({ levelName: 'Managerial round', interviewTypeId: typeLike(o, 'manag') }) },
    ],
  },
  allowDelete: true,
  optionLoaders: {
    interviewLevel: async () =>
      (await json('/api/masters/interview-levels?limit=500')).filter((r) => r.isActive).map((r) => ({ value: Number(r.id), label: roundLabel(r.levelCode, r.levelName) })),
    interviewCriteria: async () =>
      (await json('/api/masters/interview-criteria?limit=500')).filter((r) => r.isActive).map((r) => ({ value: Number(r.id), label: String(r.criteriaName) })),
    employee: async () =>
      (await json('/api/employees?limit=500')).map((r) => ({ value: Number(r.id), label: `${r.oldEmployeeCode || r.employeeCode || ''} ${r.firstName ?? ''} ${r.lastName ?? ''}`.trim() })),
    department: orgOptions('Department'),
    designation: orgOptions('Designation'),
    interviewType: async () =>
      (await json('/api/masters/interview-types?limit=500')).filter((r) => r.isActive).map((r) => ({ value: Number(r.id), label: String(r.typeName) })),
  },
};

// ─── Joining documents: table ───────────────────────────────────────────────

const DOC_CATEGORIES = ['Identity', 'Education', 'Employment', 'Other'];

const STAGES: FieldOption[] = [
  { value: 'NONE', label: 'Not required' },
  { value: 'BEFORE_OFFER', label: 'Before offer letter' },
  { value: 'BEFORE_JOINING', label: 'Before joining letter' },
];
const APPLIES_TO: FieldOption[] = [
  { value: 'ALL', label: 'Everyone' },
  { value: 'Fresher', label: 'Freshers only' },
  { value: 'Experienced', label: 'Experienced only' },
];
/** Stage-wise Documents rule: required with no stage set means Before offer letter. */
const stageOf = (r: Row) => (r.mandatory ? (r.requiredStage as string | null) ?? 'BEFORE_OFFER' : 'NONE');
/** Saved through the Stage-wise Documents endpoint, which also keeps `mandatory` in step. */
const stageSave = (r: Row, stage: string, who: string) => {
  const requiredStage = stage === 'NONE' ? null : stage;
  const applicableTo = who === 'ALL' ? null : who;
  return {
    url: '/api/masters/document-types/stages',
    method: 'PATCH' as const,
    body: { items: [{ id: r.id, requiredStage, applicableTo }] },
    patch: { requiredStage, applicableTo, mandatory: requiredStage !== null },
  };
};


const documentFields: FieldDef[] = [
  { name: 'documentName', label: 'Document name', type: 'text', required: true, maxLength: 100, placeholder: 'e.g. Aadhaar card', span: 'full' },
  { name: 'category', label: 'Category', type: 'select', required: true, options: list(DOC_CATEGORIES) },
  { name: 'departmentId', label: 'Department', type: 'select', options: [], helpText: 'Leave blank for all' },
  { name: 'designationId', label: 'Designation', type: 'select', options: [], helpText: 'Leave blank for all' },
  { name: 'employmentType', label: 'Employment type', type: 'select', options: [], helpText: 'Leave blank for all' },
  { name: 'allowedFileTypes', label: 'Allowed file types', type: 'text', placeholder: 'pdf,jpg,png' },
  { name: 'maxFileSizeMb', label: 'Maximum file size (MB)', type: 'number', min: 1, defaultValue: 5 },
  { name: 'mandatory', label: 'Required', type: 'checkbox', helpText: 'Set the stage in the list' },
  { name: 'verificationRequired', label: 'Verification required', type: 'checkbox', defaultValue: true },
  { name: 'multipleFiles', label: 'Multiple files allowed', type: 'checkbox' },
  { name: 'expiryRequired', label: 'Expiry date required', type: 'checkbox', helpText: 'e.g. passport, driving licence' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  { name: 'description', label: 'Description', type: 'textarea', maxLength: 500 },
];

const documentsSection: SectionConfig = {
  key: 'documents',
  shortTitle: 'Documents',
  summaryLine: (rows) => activeOf(rows, `${active(rows).filter((r) => r.mandatory).length} required`),
  title: 'Joining documents',
  description: 'Documents candidates hand in before joining. Codes are generated for you.',
  noun: 'document',
  nounPlural: 'documents',
  api: '/api/masters/document-types',
  layout: 'table',
  nameField: 'documentName',
  codeField: 'documentCode',
  createDefaults: () => ({ verificationRequired: true, maxFileSizeMb: 5, isActive: true }),
  columns: [
    { key: 'documentCode', label: 'Code', width: 'w-24', render: (r) => String(r.documentCode ?? '—') },
    { key: 'documentName', label: 'Name', editor: 'text', validate: (v) => (String(v ?? '').trim() ? null : 'Enter a document name') },
    { key: 'category', label: 'Category', width: 'w-32', hideOnMobile: true, render: (r) => String(r.category ?? '—') },
    {
      key: 'requiredStage', label: 'Required', editor: 'select', options: 'docStage', width: 'w-52',
      value: stageOf, save: (r, v) => stageSave(r, String(v), (r.applicableTo as string | null) ?? 'ALL'),
    },
    {
      key: 'applicableTo', label: 'Applies to', editor: 'select', options: 'docAppliesTo', width: 'w-44', hideOnMobile: true,
      value: (r) => (r.applicableTo as string | null) ?? 'ALL', save: (r, v) => stageSave(r, stageOf(r), String(v)),
    },
    { key: 'isActive', label: 'Active', editor: 'toggle', width: 'w-20' },
  ],
  fields: documentFields,
  inlineAdd: { field: 'documentName', placeholder: 'Add a document name, press Enter', picker: { field: 'category', label: 'Category', options: 'documentCategory' } },
  searchable: true,
  emptyState: { title: 'No joining documents yet', description: 'Type a document name in the row below, for example PAN card.' },
  optionLoaders: {
    documentCategory: async () => list(DOC_CATEGORIES),
    docStage: async () => STAGES,
    docAppliesTo: async () => APPLIES_TO,
    department: orgOptions('Department'),
    designation: orgOptions('Designation'),
    employeeType: orgOptions('EmployeeType', true),
  },
};

// ─── Interview: types, score & weightage, panel, process ─────────────────────

const MODES = ['Physical', 'Online', 'Phone'];
const labelIn = (opts: FieldOption[] | undefined, v: unknown, blank = '—') =>
  v === null || v === undefined || v === '' ? blank : opts?.find((o) => String(o.value) === String(v))?.label ?? `Unknown (${String(v)})`;

/**
 * "LEVEL_4" + "Level 4 — Management Round" → "L4 · Management Round".
 * The level number comes from the name, else the code; the "Level N —" prefix is dropped.
 */
export function roundLabel(code: unknown, name: unknown): string {
  const n = String(name ?? '').trim();
  const num = /level\s*(\d+)/i.exec(n)?.[1] ?? /(\d+)\s*$/.exec(String(code ?? ''))?.[1];
  const short = n.replace(/^level\s*\d+\s*[—–:-]?\s*/i, '').trim() || n;
  return num ? `L${Number(num)} · ${short}` : short;
}

/** Round cell: a small "L4" pill and the plain round name. */
const RoundCell = ({ label }: { label: string }) => {
  const m = /^(L\d+) · (.+)$/.exec(label);
  if (!m) return <span className="text-[13px]">{label}</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]">
      <span className="rounded px-1.5 py-px font-mono text-[10.5px] font-semibold" style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)', border: '1px solid var(--border-main)' }}>{m[1]}</span>
      <span style={{ color: 'var(--text-primary)' }}>{m[2]}</span>
    </span>
  );
};
const roundCell = (r: Row, o: OptionMap) => <RoundCell label={labelIn(o.interviewLevel, r.interviewLevelId)} />;

const interviewTypesSection: SectionConfig = {
  key: 'interviewTypes',
  shortTitle: 'Types',
  summaryLine: (rows) => tally(rows, 'mode'),
  title: 'Interview types',
  description: 'The kind of interview a round uses: mode, duration and what the interviewer must record.',
  noun: 'interview type',
  nounPlural: 'interview types',
  api: '/api/masters/interview-types',
  layout: 'table',
  nameField: 'typeName',
  codeField: 'typeCode',
  countsForReady: false,
  createDefaults: () => ({ evaluationRequired: true, scoreRequired: true, remarksRequired: true, interviewerRequired: true, isActive: true }),
  columns: [
    { key: 'typeCode', label: 'Code', width: 'w-24', render: (r) => String(r.typeCode ?? '—') },
    { key: 'typeName', label: 'Name', editor: 'text', validate: (v) => (String(v ?? '').trim() ? null : 'Enter a type name') },
    { key: 'mode', label: 'Mode', width: 'w-28', hideOnMobile: true, render: (r) => String(r.mode ?? '—') },
    { key: 'durationMins', label: 'Duration', width: 'w-24', hideOnMobile: true, render: (r) => (r.durationMins ? `${r.durationMins} min` : '—') },
    { key: 'isActive', label: 'Active', editor: 'toggle', width: 'w-20' },
  ],
  fields: [
    { name: 'typeName', label: 'Type name', type: 'text', required: true, maxLength: 100, placeholder: 'e.g. Technical interview', span: 'full' },
    { name: 'mode', label: 'Mode', type: 'select', required: true, options: list(MODES) },
    { name: 'durationMins', label: 'Duration (minutes)', type: 'number', min: 1 },
    { name: 'evaluationRequired', label: 'Evaluation required', type: 'checkbox', defaultValue: true },
    { name: 'scoreRequired', label: 'Score required', type: 'checkbox', defaultValue: true },
    { name: 'remarksRequired', label: 'Remarks required', type: 'checkbox', defaultValue: true },
    { name: 'interviewerRequired', label: 'Interviewer required', type: 'checkbox', defaultValue: true },
    { name: 'meetingLinkRequired', label: 'Meeting link required', type: 'checkbox', helpText: 'Needed for Online' },
    { name: 'locationRequired', label: 'Location required', type: 'checkbox', helpText: 'Needed for Physical' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
    { name: 'description', label: 'Description', type: 'textarea', maxLength: 500 },
  ],
  validate: (v): Record<string, string> | null => {
    if (v.mode === 'Online' && !v.meetingLinkRequired) return { meetingLinkRequired: 'Turn this on for an Online type' };
    if (v.mode === 'Physical' && !v.locationRequired) return { locationRequired: 'Turn this on for a Physical type' };
    return null;
  },
  searchable: true,
  allowDelete: true,
  emptyState: { title: 'No interview types yet', description: 'Add one, for example Technical interview, before adding rounds.' },
};

const RATING_SCALES: FieldOption[] = [
  { label: '10 point', value: '10' },
  { label: '5 point', value: '5' },
  { label: 'Percentage (0–100)', value: 'Percentage' },
];

const scoreSection: SectionConfig = {
  key: 'scores',
  shortTitle: 'Scoring',
  summaryLine: (rows) => activeOf(rows, `${new Set(active(rows).map((r) => r.interviewLevelId)).size} rounds covered`),
  title: 'Score and weightage',
  description: 'How each criterion is scored per round. The weightages of one round’s criteria should add up to 100%.',
  noun: 'score rule',
  nounPlural: 'score rules',
  api: '/api/masters/interview-score-configs',
  layout: 'table',
  nameField: 'configCode',
  codeField: 'configCode',
  countsForReady: false,
  createDefaults: () => ({ ratingScale: '10', minScore: 0, maxScore: 10, passingScore: 70, isActive: true }),
  columns: [
    { key: 'configCode', label: 'Code', width: 'w-24', render: (r) => String(r.configCode ?? '—') },
    { key: 'interviewLevelId', label: 'Round', render: roundCell },
    { key: 'criteriaId', label: 'Criterion', hideOnMobile: true, render: (r, o) => labelIn(o.interviewCriteria, r.criteriaId) },
    {
      key: 'weightage', label: 'Weight %', editor: 'number', min: 0, max: 100, width: 'w-32',
      validate: (v) => (v === '' || v === null ? null : Number(v) < 0 || Number(v) > 100 ? 'Use 0 to 100' : null),
    },
    {
      key: 'passingScore', label: 'Pass %', editor: 'number', min: 0, max: 100, width: 'w-32', hideOnMobile: true,
      validate: (v) => (v === '' || v === null ? null : Number(v) < 0 || Number(v) > 100 ? 'Use 0 to 100' : null),
    },
    { key: 'isActive', label: 'Active', editor: 'toggle', width: 'w-20' },
  ],
  fields: [
    { name: 'interviewLevelId', label: 'Round', type: 'select', required: true, options: [] },
    { name: 'interviewTypeId', label: 'Interview type', type: 'select', required: true, options: [] },
    { name: 'criteriaId', label: 'Criterion', type: 'select', required: true, options: [] },
    { name: 'departmentId', label: 'Department', type: 'select', options: [], helpText: 'Leave blank for all' },
    { name: 'designationId', label: 'Designation', type: 'select', options: [], helpText: 'Leave blank for all' },
    { name: 'ratingScale', label: 'Rating scale', type: 'select', options: RATING_SCALES, defaultValue: '10' },
    { name: 'minScore', label: 'Minimum score', type: 'number', min: 0, max: 100, defaultValue: 0 },
    { name: 'maxScore', label: 'Maximum score', type: 'number', min: 0, max: 100, defaultValue: 10 },
    { name: 'weightage', label: 'Weightage (%)', type: 'number', min: 0, max: 100 },
    { name: 'passingScore', label: 'Passing score (%)', type: 'number', min: 0, max: 100, defaultValue: 70 },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ],
  validate: (v) =>
    v.minScore !== '' && v.maxScore !== '' && v.minScore !== undefined && v.maxScore !== undefined && Number(v.minScore) > Number(v.maxScore)
      ? { minScore: 'Keep it at or below the maximum score' }
      : null,
  searchable: true,
  allowDelete: true,
  emptyState: { title: 'No score rules yet', description: 'Add a rule per round and criterion, for example Technical round · Problem solving · 40%.' },
};

const panelSection: SectionConfig = {
  key: 'panels',
  shortTitle: 'Panel',
  summaryLine: (rows) => `${new Set(active(rows).map((r) => r.eligibleInterviewerId)).size} interviewers · ${active(rows).length} assignments`,
  title: 'Interview panel',
  description: 'Which employees may interview, per round, department and designation.',
  noun: 'panel member',
  nounPlural: 'panel members',
  api: '/api/masters/interview-panels',
  layout: 'table',
  nameField: 'panelCode',
  codeField: 'panelCode',
  countsForReady: false,
  createDefaults: () => ({ isActive: true }),
  columns: [
    { key: 'panelCode', label: 'Code', width: 'w-24', render: (r) => String(r.panelCode ?? '—') },
    { key: 'eligibleInterviewerId', label: 'Interviewer', render: (r, o) => labelIn(o.employee, r.eligibleInterviewerId) },
    { key: 'interviewLevelId', label: 'Round', hideOnMobile: true, render: roundCell },
    { key: 'departmentId', label: 'Department', hideOnMobile: true, render: (r, o) => labelIn(o.department, r.departmentId, 'All') },
    { key: 'designationId', label: 'Designation', hideOnMobile: true, render: (r, o) => labelIn(o.designation, r.designationId, 'All') },
    { key: 'isActive', label: 'Active', editor: 'toggle', width: 'w-20' },
  ],
  fields: [
    { name: 'eligibleInterviewerId', label: 'Interviewer', type: 'select', required: true, options: [], typeToSearch: true, span: 'full' },
    { name: 'interviewLevelId', label: 'Round', type: 'select', required: true, options: [] },
    { name: 'interviewTypeId', label: 'Interview type', type: 'select', required: true, options: [] },
    { name: 'departmentId', label: 'Department', type: 'select', options: [], helpText: 'Leave blank for all' },
    { name: 'designationId', label: 'Designation', type: 'select', options: [], helpText: 'Leave blank for all' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ],
  searchable: true,
  allowDelete: true,
  emptyState: { title: 'No panel members yet', description: 'Add the employees who may interview for each round.' },
};

const processSection: SectionConfig = {
  key: 'processes',
  shortTitle: 'By department',
  summaryLine: (rows) => activeOf(rows, `${new Set(active(rows).map((r) => r.departmentId)).size} departments`),
  title: 'Interview process by department',
  description: 'The rounds a department and designation goes through, with weightages. Used to build each candidate’s interview plan.',
  noun: 'process',
  nounPlural: 'processes',
  api: '/api/masters/interview-processes',
  layout: 'custom',
  nameField: 'processName',
  countsForReady: false,
  columns: [],
  render: ({ onChanged }) => <InterviewProcessManager embedded onChanged={onChanged} />,
  emptyState: { title: 'No interview processes yet' },
};

// ─── Documents: stage-wise, other joining docs, checklist, BGV ──────────────

const otherDocsSection: SectionConfig = {
  key: 'otherDocs',
  shortTitle: 'Other documents',
  summaryLine: (rows) => `${rows.filter((r) => r.mandatory).length} required`,
  title: 'Other joining documents',
  description: 'Extra documents collected at joining, besides the ones above.',
  noun: 'document',
  nounPlural: 'documents',
  api: '/api/masters/other-joining-doc-types',
  layout: 'table',
  nameField: 'docName',
  codeField: 'docCode',
  countsForReady: false,
  columns: [
    { key: 'docCode', label: 'Code', width: 'w-24', render: (r) => String(r.docCode ?? '—') },
    { key: 'docName', label: 'Name', editor: 'text', validate: (v) => (String(v ?? '').trim() ? null : 'Enter a document name') },
    { key: 'mandatory', label: 'Required', editor: 'toggle', width: 'w-24' },
  ],
  fields: [
    { name: 'docName', label: 'Document name', type: 'text', required: true, maxLength: 200, placeholder: 'e.g. Medical fitness certificate', span: 'full' },
    { name: 'mandatory', label: 'Required', type: 'checkbox' },
    { name: 'description', label: 'Description', type: 'textarea', maxLength: 500 },
  ],
  inlineAdd: { field: 'docName', placeholder: 'Add another document, press Enter' },
  allowDelete: true,
  emptyState: { title: 'No other joining documents yet' },
};

const checklistSection: SectionConfig = {
  key: 'checklist',
  shortTitle: 'Checklist',
  summaryLine: (rows) => activeOf(rows, `${active(rows).filter((r) => r.mandatory).length} mandatory`),
  title: 'Joining checklist',
  description: 'Items ticked off for every candidate before joining.',
  noun: 'checklist item',
  nounPlural: 'checklist items',
  api: '/api/masters/checklist-master',
  layout: 'table',
  nameField: 'itemName',
  codeField: 'itemCode',
  countsForReady: false,
  createDefaults: () => ({ mandatory: true, isActive: true }),
  columns: [
    { key: 'itemCode', label: 'Code', width: 'w-24', render: (r) => String(r.itemCode ?? '—') },
    { key: 'itemName', label: 'Item', editor: 'text', validate: (v) => (String(v ?? '').trim() ? null : 'Enter an item') },
    { key: 'sourceForm', label: 'Source form', editor: 'text', placeholder: 'e.g. Joining form', width: 'w-48', hideOnMobile: true },
    { key: 'mandatory', label: 'Mandatory', editor: 'toggle', width: 'w-24' },
    { key: 'isActive', label: 'Active', editor: 'toggle', width: 'w-20' },
  ],
  fields: [
    { name: 'itemName', label: 'Checklist item', type: 'text', required: true, maxLength: 200, placeholder: 'e.g. Signed offer letter received', span: 'full' },
    { name: 'sourceForm', label: 'Source form', type: 'text', maxLength: 100, placeholder: 'Joining form this item belongs to' },
    { name: 'mandatory', label: 'Mandatory', type: 'checkbox', defaultValue: true },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ],
  inlineAdd: { field: 'itemName', placeholder: 'Add a checklist item, press Enter' },
  searchable: true,
  allowDelete: true,
  emptyState: { title: 'No checklist items yet' },
};

const bgvSection: SectionConfig = {
  key: 'bgv',
  shortTitle: 'BGV steps',
  summaryLine: (rows) => chain(rows, 'stepName', 'sequence'),
  title: 'BGV steps',
  description: 'Background-verification checks, in the order they run. Drag to reorder.',
  noun: 'step',
  nounPlural: 'steps',
  api: '/api/masters/bgv-steps',
  layout: 'ordered',
  orderField: 'sequence',
  nameField: 'stepName',
  codeField: 'stepCode',
  countsForReady: false,
  createDefaults: (rows) => ({ sequence: rows.reduce((m, r) => Math.max(m, Number(r.sequence ?? 0)), 0) + 1, isActive: true }),
  columns: [
    { key: 'stepName', label: 'Step', editor: 'text', validate: (v) => (String(v ?? '').trim() ? null : 'Enter a step name') },
    { key: 'isActive', label: 'Active', editor: 'toggle', width: 'w-20' },
  ],
  fields: [
    { name: 'stepName', label: 'Step name', type: 'text', required: true, maxLength: 100, placeholder: 'e.g. Education verification', span: 'full' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ],
  inlineAdd: { field: 'stepName', placeholder: 'Add a BGV step, press Enter' },
  allowDelete: true,
  emptyState: { title: 'No BGV steps yet', description: 'Type a step below, for example Education verification.' },
};

/** Drawer select fields that take a loaded option list: field name → option list name. */
export const FIELD_OPTION_SOURCES: Record<string, string> = {
  interviewTypeId: 'interviewType',
  interviewLevelId: 'interviewLevel',
  criteriaId: 'interviewCriteria',
  eligibleInterviewerId: 'employee',
  departmentId: 'department',
  designationId: 'designation',
  employmentType: 'employeeType',
};

// ─── tabs ───────────────────────────────────────────────────────────────────

export const SETUP_TABS: TabConfig[] = [
  {
    key: 'sourcing-sla',
    label: 'Sourcing and SLA',
    icon: 'clock',
    primaryAction: { label: 'Add channel', section: 'channels' },
    sections: [slaSection, sourcingSection],
    summary: (d) => `${plural(active(d.channels ?? []).length, 'channel', 'channels')}, ${plural(active(d.sla ?? []).length, 'SLA', 'SLAs')}`,
    tourListTip: 'Type the days for each status and click away to save. Add channels in the box under the chips; select a chip to edit it, or use its buttons to mark it inactive or remove it.',
  },
  {
    key: 'interview',
    label: 'Interview setup',
    icon: 'recruitment',
    primaryAction: { label: 'Add round', section: 'rounds' },
    // Setup order: panel types come first because a round picks one.
    sections: [interviewTypesSection, roundsSection, scoreSection, panelSection, processSection],
    summary: (d) => {
      const rows = active(d.rounds ?? []);
      return `${plural(rows.length, 'round', 'rounds')}, ${rows.filter((r) => r.mandatory).length} mandatory`;
    },
    tourListTip: 'Rounds run top to bottom. Drag a row by its handle, or focus the handle and press the up and down arrow keys, to change the order. It saves as soon as you drop.',
  },
  {
    key: 'documents',
    label: 'Joining documents',
    icon: 'document',
    primaryAction: { label: 'Add document', section: 'documents' },
    sections: [documentsSection, otherDocsSection, checklistSection, bgvSection],
    summary: (d) => {
      const rows = active(d.documents ?? []);
      return `${plural(rows.length, 'document', 'documents')}, ${rows.filter((r) => r.mandatory).length} required`;
    },
    tourListTip: 'Search or filter by Active and Inactive. Rename a document in place, choose when it is required (before the offer or the joining letter) and who it applies to; each change saves by itself.',
  },
];

export const TAB_KEYS = SETUP_TABS.map((t) => t.key);

/** Ready = every section of the tab that counts toward it has at least one active record. */
export const isTabReady = (tab: TabConfig, data: Record<string, Row[]>) =>
  tab.sections.filter((s) => s.countsForReady !== false).every((s) => active(data[s.key] ?? []).length > 0);
