'use client';

import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import { BANK_FIELDS } from '@/lib/payroll/bankFileFormat';

const baseFields: FieldDef[] = [
  { name: 'name', label: 'Template Name', type: 'text', required: true, placeholder: 'e.g. HDFC RTGS Format' },
  { name: 'bankName', label: 'Bank Name', type: 'text', required: true, placeholder: 'e.g. HDFC Bank' },
  { name: 'fileFormat', label: 'File Format', type: 'select', required: true, defaultValue: 'CSV', options: [
    { label: 'CSV', value: 'CSV' },
    { label: 'XLSX', value: 'XLSX' },
    { label: 'TXT', value: 'TXT' },
    { label: 'Fixed Width', value: 'FIXED_WIDTH' },
  ] },
  { name: 'delimiter', label: 'Delimiter', type: 'text', defaultValue: ',', helpText: 'Column separator for CSV / TXT. Not used for XLSX and Fixed Width' },
  { name: 'columnMapping', label: 'Column Mapping (JSON)', type: 'textarea', required: true, placeholder: '[{"field":"employeeName","label":"Name"},{"field":"accountNumber","label":"Account No"},{"field":"ifscCode","label":"IFSC"},{"field":"netSalary","label":"Amount"}]', helpText: `One entry per column. Fields: ${Object.entries(BANK_FIELDS).map(([k, v]) => `${k} (${v})`).join(', ')}. Add "value" for a fixed text, and "width" / "pad" for Fixed Width.` },
  { name: 'headerRow', label: 'Include Header Row', type: 'checkbox', defaultValue: true },
  { name: 'footerRow', label: 'Include Footer Row', type: 'checkbox', defaultValue: false },
  { name: 'footerTemplate', label: 'Footer Template', type: 'textarea', helpText: 'Last line of the file, e.g. TOTAL|{count}|{total}' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

// Code is optional on Add (blank → the server assigns BFT001, BFT002…), shown read-only on Edit.
const fields = (isEditing: boolean): FieldDef[] => [
  isEditing ? { name: 'code', label: 'Code', type: 'text', disabled: true, helpText: 'Generated automatically' } : codeField(),
  ...baseFields,
];

interface BankFileTemplateRow {
  id: number;
  code: string;
  name: string;
  bankName: string;
  fileFormat: string;
  delimiter: string;
  columnMapping: string;
  headerRow: boolean;
  footerRow: boolean;
  footerTemplate: string | null;
  isActive: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  [key: string]: unknown;
}

const columns: Column<BankFileTemplateRow>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'name', label: 'Name' },
  { key: 'bankName', label: 'Bank' },
  { key: 'fileFormat', label: 'Format' },
];

export default function BankFileTemplatesPage() {
  return (
    <SlabPage<BankFileTemplateRow>
      title="Bank File Templates"
      apiPath="/api/masters/bank-file-templates"
      mastersGroup="statutory"
      fields={fields}
      columns={columns}
      itemLabel="Bank File Template"
    />
  );
}
