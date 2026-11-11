'use client';

import RecruitmentMasterPage, { labelOf, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

/** BRD §6 — recommended recruitment email events. Stored as the template's `event`. */
const EVENTS = [
  'Application Received', 'Call Interview Invitation', 'Interview Scheduled', 'Interview Rescheduled', 'Interview Reminder',
  'Document Request', 'Document Re-upload Request', 'Interview Selected', 'Interview Rejected', 'Candidate On Hold',
  'Final Selection', 'Offer Letter', 'Offer Reminder', 'Offer Acceptance', 'Joining Reminder', 'Joining Confirmation',
  'Recruitment Cancellation',
  'Interviewer Assignment', 'Interviewer Reschedule Notice', 'Interviewer Reminder', 'Evaluation Pending',
].map((e) => ({ label: e, value: e }))
  // Templates created before the event list was fixed use these spellings; keep them
  // selectable so editing one doesn't blank its event.
  .concat(['welcome', 'interview_scheduled', 'rejection', 'offer_sent', 'joining'].map((e) => ({ label: `${e} (older name)`, value: e })));

const LANGUAGES = [{ label: 'English', value: 'en' }, { label: 'Hindi', value: 'hi' }, { label: 'Tamil', value: 'ta' }];

const PLACEHOLDERS =
  '{{CandidateName}} {{ApplicationNo}} {{Department}} {{Designation}} {{InterviewLevel}} {{InterviewType}} {{InterviewDate}} {{InterviewTime}} {{InterviewerName}} {{MeetingLink}} {{InterviewMode}} {{JoinLink}} {{Venue}} {{ModeNote}} {{JoiningDate}} {{OfferNo}} {{CompanyName}} {{HRContact}}';

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'templateCode', label: 'Template Code', type: 'text', required: true, placeholder: 'e.g. EML-INT-INV', maxLength: 20 },
  { name: 'templateName', label: 'Template Name', type: 'text', required: true, maxLength: 100 },
  { name: 'event', label: 'Event', type: 'select', required: true, options: EVENTS },
  { name: 'language', label: 'Language', type: 'select', options: LANGUAGES, defaultValue: 'en' },
  { name: 'departmentId', label: 'Department', type: 'select', options: lk.department, helpText: 'Leave blank for all' },
  { name: 'designationId', label: 'Designation', type: 'select', options: lk.designation, helpText: 'Leave blank for all' },
  { name: 'subject', label: 'Subject', type: 'text', required: true, span: 'full', placeholder: 'Interview Invitation – {{Designation}} – {{CompanyName}}', maxLength: 500 },
  { name: 'body', label: 'Email Body', type: 'textarea', required: true, helpText: `Placeholders: ${PLACEHOLDERS}` },
  { name: 'toRecipients', label: 'To', type: 'text', placeholder: 'Default: candidate' },
  { name: 'ccRecipients', label: 'CC', type: 'text' },
  { name: 'bccRecipients', label: 'BCC', type: 'text' },
  { name: 'attachmentUrl', label: 'Attachment (URL)', type: 'text' },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'templateCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'templateName', label: 'Template' },
  { key: 'event', label: 'Event' },
  { key: 'subject', label: 'Subject' },
  { key: 'departmentId', label: 'Department', render: (r) => (r.departmentId ? labelOf(lk.department, r.departmentId) : 'All') },
  { key: 'language', label: 'Language' },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Email Templates"
      subtitle="Recruitment emails sent automatically at each stage. Use {{Placeholders}} for candidate and interview details."
      noun="Email Template"
      autoCode="templateCode"
      apiPath="/api/masters/email-templates"
      lookups={['department', 'designation']}
      fields={fields}
      columns={columns}
      defaults={{ language: 'en' }}
    />
  );
}
