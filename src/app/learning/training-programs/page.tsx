'use client';

import { useState, useEffect } from 'react';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, SectionCard } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface Program {
  id: number;
  code: string | null;
  name: string;
  competencyId: number | null;
  skillId: number | null;
  category: string | null;
  type: string | null;
  objective: string | null;
  learningOutcome: string | null;
  targetAudience: string | null;
  method: string | null;
  duration: string | number | null;
  durationUnit: string;
  assessmentRequired: boolean;
  certificationRequired: boolean;
  isMandatory: boolean;
  validityMonths: number | null;
  refresherFrequency: string | null;
  estimatedCost: string | number | null;
}

// Add: type a code or leave it blank for the next TPR### in sequence.
// Edit: the code is shown read-only.
const addCodeField: FieldDef = codeField();

const fields: FieldDef[] = [
  { name: 'code', label: 'Code', type: 'text', disabled: true, placeholder: 'Generated automatically' },
  { name: 'name', label: 'Program Name', type: 'text', required: true },
  { name: 'category', label: 'Category', type: 'select', options: [
    { value: 'TECHNICAL', label: 'Technical' },
    { value: 'FUNCTIONAL', label: 'Functional' },
    { value: 'BEHAVIORAL', label: 'Behavioral' },
    { value: 'LEADERSHIP', label: 'Leadership' },
    { value: 'COMPLIANCE', label: 'Compliance' },
    { value: 'SAFETY', label: 'Safety' },
  ], info: 'The kind of training, used to filter and report. Example: Safety for fire drill, Technical for CNC setup.' },
  { name: 'type', label: 'Type', type: 'select', options: [
    { value: 'INTERNAL', label: 'Internal' },
    { value: 'EXTERNAL', label: 'External' },
  ], info: 'Internal = run by your own trainers. External = run by an outside institute or provider.' },
  { name: 'method', label: 'Method', type: 'select', options: [
    { value: 'CLASSROOM', label: 'Classroom' },
    { value: 'ONLINE', label: 'Online' },
    { value: 'OJT', label: 'On the Job' },
    { value: 'SEMINAR', label: 'Seminar' },
    { value: 'WORKSHOP', label: 'Workshop' },
  ], info: 'How it is taught. On the Job = learning at the machine with a trainer beside you. Online here only labels the program — online courses are built under Online Courses.' },
  { name: 'duration', label: 'Duration', type: 'number', info: 'How long one run of the program takes, in the unit chosen next. Example: 6 hours.' },
  { name: 'durationUnit', label: 'Duration Unit', type: 'select', options: [
    { value: 'HOURS', label: 'Hours' },
    { value: 'DAYS', label: 'Days' },
  ], defaultValue: 'HOURS' },
  { name: 'objective', label: 'Objective', type: 'textarea', info: 'Why the program is run. Example: "Cut machine setup errors on the CNC line."' },
  { name: 'learningOutcome', label: 'Learning Outcome', type: 'textarea', info: 'What a person can do after it. Example: "Can set tool offsets without help."' },
  { name: 'targetAudience', label: 'Target Audience', type: 'text', info: 'Who should attend, in words. Example: Production operators, Quality inspectors.' },
  { name: 'estimatedCost', label: 'Estimated Cost', type: 'number', info: 'Expected cost of one run in rupees, used when planning the training budget. Leave empty if free or unknown.' },
  { name: 'assessmentRequired', label: 'Assessment Required', type: 'checkbox', info: 'Tick if attendees must take a test after the program. Set the test up under Assessments.' },
  { name: 'certificationRequired', label: 'Certification Required', type: 'checkbox', info: 'Tick if a certificate is issued on completion. Issue it under Certificates.' },
  { name: 'isMandatory', label: 'Mandatory Program', type: 'checkbox', helpText: 'All eligible employees must complete this program', info: 'Tick for trainings everyone in the target group must do. Example: Fire safety for all departments.' },
  { name: 'validityMonths', label: 'Certification Validity (months)', type: 'number', info: 'How long the certificate stays valid. Example: 12 for a yearly refresher. Leave empty if it never expires.' },
  { name: 'refresherFrequency', label: 'Refresher Frequency', type: 'text', info: 'How often it should be repeated, in words. Example: Every year. Leave empty if no refresher is needed.' },
];

const PROGRAM_FILTERS: FilterDef<Program>[] = [
  { key: 'category', label: 'Categories', get: (r) => r.category },
  { key: 'type', label: 'Types', get: (r) => r.type },
  { key: 'method', label: 'Methods', get: (r) => r.method },
];

export default function TrainingProgramsPage() {
  const [records, setRecords] = useState<Program[]>([]);
  const [competencies, setCompetencies] = useState<{ id: number; name: string }[]>([]);
  const [skills, setSkills] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const f = useTableFilters(records, PROGRAM_FILTERS);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [res, cRes, sRes] = await Promise.all([
          fetch('/api/training-programs?full=1'),
          fetch('/api/competencies'),
          fetch('/api/skills'),
        ]);
        if (!res.ok) throw new Error('Failed to fetch');
        const [json, cJson, sJson] = await Promise.all([res.json(), cRes.json(), sRes.json()]);
        if (!mounted) return;
        setRecords(json);
        setCompetencies(Array.isArray(cJson) ? cJson : cJson.data ?? []);
        setSkills(Array.isArray(sJson) ? sJson : sJson.data ?? []);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refresh]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ durationUnit: 'HOURS' });
    setModalOpen(true);
  };

  const handleEdit = (row: Program) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code ?? '',
      name: row.name,
      category: row.category ?? '',
      type: row.type ?? '',
      method: row.method ?? '',
      duration: row.duration != null ? Number(row.duration) : '',
      durationUnit: row.durationUnit,
      objective: row.objective ?? '',
      learningOutcome: row.learningOutcome ?? '',
      targetAudience: row.targetAudience ?? '',
      validityMonths: row.validityMonths ?? '',
      refresherFrequency: row.refresherFrequency ?? '',
      competencyId: row.competencyId ?? '',
      skillId: row.skillId ?? '',
      assessmentRequired: row.assessmentRequired,
      certificationRequired: row.certificationRequired,
      isMandatory: row.isMandatory ?? false,
      estimatedCost: row.estimatedCost != null ? Number(row.estimatedCost) : '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload = { ...values };
    const url = editingId ? `/api/training-programs/${editingId}` : '/api/training-programs';
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-programs/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const columns: Column<Program>[] = [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Program', sortable: true },
    { key: 'category', label: 'Category', render: (r) => r.category ?? '—' },
    { key: 'type', label: 'Type', render: (r) => r.type ?? '—' },
    { key: 'method', label: 'Method', render: (r) => r.method ?? '—' },
    { key: 'duration', label: 'Duration', render: (r) => (r.duration != null ? `${r.duration} ${r.durationUnit}` : '—') },
    { key: 'assessmentRequired', label: 'Assessment', render: (r) => (r.assessmentRequired ? 'Yes' : 'No') },
    { key: 'certificationRequired', label: 'Certified', render: (r) => (r.certificationRequired ? 'Yes' : 'No') },
    { key: 'estimatedCost', label: 'Est. Cost', render: (r) => (r.estimatedCost != null ? `₹${Number(r.estimatedCost).toLocaleString('en-IN')}` : '—') },
  ];

  // Competency/skill links drive the recommendation engine (BRD §32).
  const linkFields: FieldDef[] = [
    { name: 'competencyId', label: 'Addresses Competency', type: 'select', options: competencies.map((c) => ({ label: c.name, value: c.id })), info: 'The competency this program improves, so it can be suggested for that gap. Leave empty if none.' },
    { name: 'skillId', label: 'Addresses Skill', type: 'select', options: skills.map((s) => ({ label: s.name, value: s.id })), info: 'The shop-floor skill this program builds. Set its level step in the Training Catalogue so skill gaps find it. Example: TIG Welding.' },
  ];
  const allFields = [...fields, ...linkFields];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Classroom Programs"
        description="Classroom and on-the-job programs. Link each one to a skill so a skill gap can find it, then plan it in the Training Plan and schedule sessions."
        actions={
          <Button variant="primary" onClick={handleAdd}>
            + Add Program
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Programs" value={records.length} tone="info" />
        <KPICard label="With Assessment" value={records.filter((r) => r.assessmentRequired).length} tone="warning" />
        <KPICard label="Certified Programs" value={records.filter((r) => r.certificationRequired).length} tone="success" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <SectionCard title="Programs" count={loading ? undefined : f.filtered.length} flush>
        <DataTable variant="card" columns={columns} data={f.filtered} loading={loading} filters={f.controls} onEdit={handleEdit} onDelete={(row) => setDeleteId(row.id)} />
      </SectionCard>

      <FormModal
        title={editingId ? 'Edit Program' : 'Add Program'}
        fields={editingId ? allFields : allFields.map((f) => (f.name === 'code' ? addCodeField : f))}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete Program"
        message="Are you sure you want to delete this training program?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
