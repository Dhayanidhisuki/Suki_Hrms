/**
 * Learning industry presets — starter skill library per department, the skill
 * level scale, mandatory / recurring trainings with validity, and a yearly
 * learning-hours target. Research: docs/LEARNING_INDUSTRY_ENHANCEMENT_2026-11-16.md.
 *
 *   Manufacturing (AS9100 / IATF): 4-level ILUO-style scale — 3 "Qualified"
 *   needs a supervisor + QA sign-off; trainings from KUN's Annual Training
 *   Calendar; Stores skills from KUN's Skill Matrix; 24 h / year.
 *   IT: 5-level proficiency scale (Novice → Expert); annual compliance
 *   trainings (POSH, InfoSec, DPDP); cloud certifications; 40 h / year.
 *
 * Validity months are proposed defaults — every program stays editable.
 */

export const LEARNING_INDUSTRIES = ['MANUFACTURING', 'IT'] as const;
export type LearningIndustry = (typeof LEARNING_INDUSTRIES)[number];

export interface LibraryLevel { levelNumber: number; name: string; description: string }
export interface LibrarySkill { code: string; name: string; category: string }
export interface SkillTrack {
  key: string;
  label: string;
  /** Default department name to map to (matched case-insensitively against the company's departments). */
  departmentHint: string;
  requiredLevel: number;
  skills: LibrarySkill[];
}
export interface LibraryProgram {
  code: string;
  name: string;
  type: 'Competency Based' | 'Awareness Based' | 'Certification' | 'Compliance';
  audience: string;
  method: string;
  durationHours: number;
  validityMonths: number | null;
  isMandatory: boolean;
  certificationRequired: boolean;
  assessmentRequired: boolean;
  /** Skill (by code) this program closes a gap in — lets a skill gap pick its program. */
  skillCode?: string;
}
export interface LearningPreset {
  industry: LearningIndustry;
  label: string;
  summary: string;
  levels: LibraryLevel[];
  /** Level counted as "qualified" for coverage, and the trainer level. */
  qualifiedLevel: number;
  trainerLevel: number;
  coverageTarget: number;
  hoursPerYear: number;
  tracks: SkillTrack[];
  programs: LibraryProgram[];
}

const s = (code: string, name: string, category: string): LibrarySkill => ({ code, name, category });

export const LEARNING_PRESETS: Record<LearningIndustry, LearningPreset> = {
  MANUFACTURING: {
    industry: 'MANUFACTURING',
    label: 'Manufacturing',
    summary: 'ILUO-style 4-level scale, 3 qualified people per skill (1 trainer), KUN calendar trainings with re-qualification, 24 h / year.',
    levels: [
      { levelNumber: 1, name: 'I — Instructed', description: 'Has been shown the job; observes and learns. Not allowed to work alone.' },
      { levelNumber: 2, name: 'L — Learning', description: 'Does the job under supervision; output checked.' },
      { levelNumber: 3, name: 'U — Qualified', description: 'Works independently to standard. Signed off by supervisor and QA.' },
      { levelNumber: 4, name: 'O — Trainer', description: 'Can train and certify others (TWI Job Instruction).' },
    ],
    qualifiedLevel: 3,
    trainerLevel: 4,
    coverageTarget: 3,
    hoursPerYear: 24,
    tracks: [
      { key: 'PROD', label: 'Production (CNC)', departmentHint: 'Production', requiredLevel: 3, skills: [
        s('MFG-SK-DRG', 'Drawing reading & GD&T', 'Technical'),
        s('MFG-SK-CNCT', 'CNC turning setup', 'Technical'),
        s('MFG-SK-VMC', 'VMC setup & operation', 'Technical'),
        s('MFG-SK-CNCP', 'CNC programming (G-code / CAM)', 'Technical'),
        s('MFG-SK-TOOL', 'Tool offset & tool-life management', 'Technical'),
        s('MFG-SK-INPI', 'In-process inspection', 'Quality'),
        s('MFG-SK-ROUTE', 'Route-card / traveller adherence', 'Process'),
        s('MFG-SK-5SFOD', '5S & FOD prevention', 'Process'),
      ] },
      { key: 'QUAL', label: 'Quality', departmentHint: 'Quality', requiredLevel: 3, skills: [
        s('MFG-SK-MIC', 'Micrometer', 'Measuring'),
        s('MFG-SK-VERN', 'Vernier caliper', 'Measuring'),
        s('MFG-SK-HGT', 'Height gauge (1D / 2D)', 'Measuring'),
        s('MFG-SK-BORE', 'Bore dial gauge', 'Measuring'),
        s('MFG-SK-GAUGE', 'Thread / plug / ring gauges', 'Measuring'),
        s('MFG-SK-CMM', 'CMM operation', 'Measuring'),
        s('MFG-SK-FAI', 'First article inspection (AS9102)', 'Quality'),
        s('MFG-SK-SPC', 'SPC & MSA / Gauge R&R', 'Quality'),
        s('MFG-SK-NCR', 'NCR / MRB handling', 'Quality'),
        s('MFG-SK-STAMP', 'Acceptance stamp use', 'Compliance'),
      ] },
      { key: 'MAINT', label: 'Maintenance', departmentHint: 'Maintenance', requiredLevel: 3, skills: [
        s('MFG-SK-PM', 'Preventive maintenance', 'Technical'),
        s('MFG-SK-HYD', 'Hydraulics & pneumatics', 'Technical'),
        s('MFG-SK-CTRL', 'CNC controller troubleshooting (Fanuc / Siemens)', 'Technical'),
        s('MFG-SK-LOTO', 'Electrical safety & LOTO', 'Safety'),
        s('MFG-SK-WHY', 'Why-why breakdown analysis', 'Process'),
        s('MFG-SK-TPM', 'TPM', 'Process'),
      ] },
      // KUN Skill Matrix — STORE (customer form): Tools / RM knowledge, ERP, FOD, communication, EMS …
      { key: 'STORES', label: 'Stores', departmentHint: 'Store', requiredLevel: 3, skills: [
        s('MFG-SK-TOOLK', 'Tools knowledge', 'Technical'),
        s('MFG-SK-RMK', 'Raw material knowledge', 'Technical'),
        s('MFG-SK-ERP', 'ERP transactions (GRN / issue / bin)', 'Digital'),
        s('MFG-SK-FODK', 'Foreign object damage (FOD) knowledge', 'Process'),
        s('MFG-SK-TRACE', 'Heat / lot traceability & CoC check', 'Quality'),
        s('MFG-SK-FIFO', 'FIFO & shelf-life control', 'Process'),
        s('MFG-SK-EMS', 'EMS policy, objectives & hazardous waste', 'Compliance'),
        s('MFG-SK-COMM', 'Communication skill', 'Soft Skill'),
      ] },
      { key: 'ENG', label: 'Engineering (MED)', departmentHint: 'Engineering', requiredLevel: 3, skills: [
        s('MFG-SK-PPLAN', 'Process planning', 'Technical'),
        s('MFG-SK-NX', 'Unigraphics / NX CAM', 'Digital'),
        s('MFG-SK-CAD', 'AutoCAD / SolidWorks', 'Digital'),
        s('MFG-SK-PFMEA', 'PFMEA & control plan', 'Quality'),
        s('MFG-SK-APQP', 'APQP & PPAP', 'Quality'),
      ] },
    ],
    // KUN Annual Training Calendar 2025-26 topics + AS9100 7.3 / 8.1.4 awareness.
    programs: [
      { code: 'MFG-TP-INDUCT', name: 'New hire orientation & ethical culture', type: 'Awareness Based', audience: 'All new joiners', method: 'Classroom', durationHours: 4, validityMonths: null, isMandatory: true, certificationRequired: false, assessmentRequired: false },
      { code: 'MFG-TP-MEAS', name: 'Measuring instruments & material handling', type: 'Competency Based', audience: 'Deburring, Production, Quality, Stores, WIP, Packing', method: 'Classroom + OJT', durationHours: 6, validityMonths: 24, isMandatory: false, certificationRequired: true, assessmentRequired: true, skillCode: 'MFG-SK-MIC' },
      { code: 'MFG-TP-CNC', name: 'CNC turning, turn-milling, VMC & programming', type: 'Competency Based', audience: 'MED, Production, Quality', method: 'Classroom + OJT', durationHours: 16, validityMonths: null, isMandatory: false, certificationRequired: true, assessmentRequired: true, skillCode: 'MFG-SK-CNCT' },
      { code: 'MFG-TP-AS9100', name: 'AS9100D, AS13100 & ISO 13485 awareness', type: 'Awareness Based', audience: 'All departments', method: 'Classroom', durationHours: 3, validityMonths: 12, isMandatory: true, certificationRequired: true, assessmentRequired: true },
      { code: 'MFG-TP-APQP', name: 'APQP & PPAP', type: 'Competency Based', audience: 'MED, Quality, Production', method: 'Classroom', durationHours: 8, validityMonths: null, isMandatory: false, certificationRequired: false, assessmentRequired: true, skillCode: 'MFG-SK-APQP' },
      { code: 'MFG-TP-FOD', name: 'FOD prevention programme', type: 'Competency Based', audience: 'MED, Production, Quality, Deburring, Packing, Stores', method: 'Classroom', durationHours: 2, validityMonths: 12, isMandatory: true, certificationRequired: true, assessmentRequired: true, skillCode: 'MFG-SK-5SFOD' },
      { code: 'MFG-TP-MSA', name: 'Calibration, MSA & Gauge R&R', type: 'Competency Based', audience: 'Quality, MED, Production', method: 'Classroom + practical', durationHours: 6, validityMonths: 24, isMandatory: false, certificationRequired: true, assessmentRequired: true, skillCode: 'MFG-SK-SPC' },
      { code: 'MFG-TP-PPLAN', name: 'Process planning (Unigraphics, AutoCAD, SolidWorks)', type: 'Competency Based', audience: 'MED engineers', method: 'Classroom + lab', durationHours: 16, validityMonths: null, isMandatory: false, certificationRequired: false, assessmentRequired: true, skillCode: 'MFG-SK-PPLAN' },
      { code: 'MFG-TP-FIRE', name: 'Emergency preparedness — fire safety & first aid', type: 'Awareness Based', audience: 'All departments', method: 'Classroom + drill', durationHours: 3, validityMonths: 12, isMandatory: true, certificationRequired: true, assessmentRequired: false },
      { code: 'MFG-TP-PFMEA', name: 'PFMEA', type: 'Competency Based', audience: 'MED, Production, Quality', method: 'Classroom', durationHours: 8, validityMonths: null, isMandatory: false, certificationRequired: false, assessmentRequired: true, skillCode: 'MFG-SK-PFMEA' },
      { code: 'MFG-TP-GDT', name: 'GD&T, problem solving & human factors', type: 'Competency Based', audience: 'Quality, MED, HR, Production', method: 'Classroom', durationHours: 8, validityMonths: 24, isMandatory: false, certificationRequired: true, assessmentRequired: true, skillCode: 'MFG-SK-DRG' },
      { code: 'MFG-TP-STAMP', name: 'Acceptance authority media (stamps, e-signature)', type: 'Competency Based', audience: 'MED, Quality, Production, Purchase', method: 'Classroom', durationHours: 2, validityMonths: 12, isMandatory: true, certificationRequired: true, assessmentRequired: true, skillCode: 'MFG-SK-STAMP' },
      { code: 'MFG-TP-REACH', name: 'REACH, RoHS, CA Prop 65 & conflict minerals', type: 'Awareness Based', audience: 'MED, Quality, Production, Stores, Purchase', method: 'Classroom', durationHours: 2, validityMonths: 24, isMandatory: false, certificationRequired: false, assessmentRequired: true },
      { code: 'MFG-TP-ETHICS', name: 'Product safety, ethics & counterfeit parts (AS9100 7.3 / 8.1.4)', type: 'Awareness Based', audience: 'All; counterfeit module for Purchase, Stores, Quality', method: 'Classroom / e-learning', durationHours: 2, validityMonths: 12, isMandatory: true, certificationRequired: true, assessmentRequired: true },
    ],
  },
  IT: {
    industry: 'IT',
    label: 'IT / Software',
    summary: '5-level proficiency scale, annual compliance trainings (POSH, InfoSec, DPDP), cloud certifications, 40 h / year.',
    levels: [
      { levelNumber: 1, name: 'Novice', description: 'Aware of the skill; needs step-by-step guidance.' },
      { levelNumber: 2, name: 'Beginner', description: 'Handles simple tasks with help.' },
      { levelNumber: 3, name: 'Competent', description: 'Works independently on typical tasks.' },
      { levelNumber: 4, name: 'Proficient', description: 'Handles complex work; reviews others.' },
      { levelNumber: 5, name: 'Expert', description: 'Sets direction; teaches and designs.' },
    ],
    qualifiedLevel: 3,
    trainerLevel: 5,
    coverageTarget: 2,
    hoursPerYear: 40,
    tracks: [
      { key: 'ENG', label: 'Engineering', departmentHint: 'Engineering', requiredLevel: 3, skills: [
        s('IT-SK-LANG', 'Primary language (Java / .NET / Python / TypeScript)', 'Technical'),
        s('IT-SK-FE', 'Frontend framework (React / Angular)', 'Technical'),
        s('IT-SK-SQL', 'SQL & data modelling', 'Technical'),
        s('IT-SK-GIT', 'Git & code review', 'Technical'),
        s('IT-SK-TEST', 'Unit testing', 'Quality'),
        s('IT-SK-SEC', 'Secure coding (OWASP Top 10)', 'Security'),
        s('IT-SK-CLOUD', 'Cloud (AWS / Azure)', 'Technical'),
        s('IT-SK-DESIGN', 'System design', 'Technical'),
      ] },
      { key: 'QA', label: 'QA', departmentHint: 'QA', requiredLevel: 3, skills: [
        s('IT-SK-TDES', 'Test design', 'Quality'),
        s('IT-SK-AUTO', 'Test automation (Selenium / Playwright)', 'Quality'),
        s('IT-SK-API', 'API testing (Postman)', 'Quality'),
        s('IT-SK-PERF', 'Performance testing (JMeter)', 'Quality'),
      ] },
      { key: 'OPS', label: 'DevOps / Infra', departmentHint: 'IT', requiredLevel: 3, skills: [
        s('IT-SK-LINUX', 'Linux administration', 'Technical'),
        s('IT-SK-CICD', 'CI/CD & Docker / Kubernetes', 'Technical'),
        s('IT-SK-IAC', 'Terraform (infrastructure as code)', 'Technical'),
        s('IT-SK-OBS', 'Monitoring & incident management', 'Technical'),
      ] },
      { key: 'PRO', label: 'Professional', departmentHint: '', requiredLevel: 3, skills: [
        s('IT-SK-AGILE', 'Agile / Scrum', 'Process'),
        s('IT-SK-EST', 'Estimation', 'Process'),
        s('IT-SK-CLIENT', 'Client communication', 'Soft Skill'),
        s('IT-SK-LEAD', 'People leadership', 'Soft Skill'),
      ] },
    ],
    programs: [
      { code: 'IT-TP-POSH', name: 'POSH awareness', type: 'Compliance', audience: 'All employees (and at induction)', method: 'E-learning', durationHours: 1, validityMonths: 12, isMandatory: true, certificationRequired: true, assessmentRequired: true },
      { code: 'IT-TP-INFOSEC', name: 'Information security awareness (ISO 27001)', type: 'Compliance', audience: 'All employees', method: 'E-learning', durationHours: 1, validityMonths: 12, isMandatory: true, certificationRequired: true, assessmentRequired: true },
      { code: 'IT-TP-DPDP', name: 'Data privacy (DPDP Act)', type: 'Compliance', audience: 'All employees', method: 'E-learning', durationHours: 1, validityMonths: 12, isMandatory: true, certificationRequired: true, assessmentRequired: true },
      { code: 'IT-TP-COC', name: 'Code of conduct & anti-bribery', type: 'Compliance', audience: 'All employees', method: 'E-learning', durationHours: 1, validityMonths: 12, isMandatory: true, certificationRequired: true, assessmentRequired: false },
      { code: 'IT-TP-SECCODE', name: 'Secure coding (OWASP Top 10)', type: 'Competency Based', audience: 'Developers', method: 'Workshop', durationHours: 4, validityMonths: 12, isMandatory: false, certificationRequired: true, assessmentRequired: true, skillCode: 'IT-SK-SEC' },
      { code: 'IT-TP-AWS', name: 'AWS certification preparation', type: 'Certification', audience: 'Developers, DevOps', method: 'Self-paced + exam', durationHours: 30, validityMonths: 36, isMandatory: false, certificationRequired: true, assessmentRequired: false, skillCode: 'IT-SK-CLOUD' },
      { code: 'IT-TP-AZURE', name: 'Azure certification preparation', type: 'Certification', audience: 'Developers, DevOps', method: 'Self-paced + exam', durationHours: 30, validityMonths: 12, isMandatory: false, certificationRequired: true, assessmentRequired: false },
      { code: 'IT-TP-AUTO', name: 'Test automation with Playwright', type: 'Competency Based', audience: 'QA engineers', method: 'Workshop', durationHours: 12, validityMonths: null, isMandatory: false, certificationRequired: false, assessmentRequired: true, skillCode: 'IT-SK-AUTO' },
      { code: 'IT-TP-AGILE', name: 'Agile & Scrum fundamentals', type: 'Awareness Based', audience: 'All delivery staff', method: 'Workshop', durationHours: 6, validityMonths: null, isMandatory: false, certificationRequired: false, assessmentRequired: false, skillCode: 'IT-SK-AGILE' },
    ],
  },
};

export function isLearningIndustry(v: unknown): v is LearningIndustry {
  return typeof v === 'string' && (LEARNING_INDUSTRIES as readonly string[]).includes(v);
}
