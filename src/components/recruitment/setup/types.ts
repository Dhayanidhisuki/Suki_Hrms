/**
 * Config shapes for Recruitment Setup (/recruitment/setup).
 *
 * The page is one generic shell — progress strip, MasterList, MasterDrawer,
 * guided tour — driven by SETUP_TABS (config.tsx). A tab holds one or more
 * sections; each section is one master with its own existing API. Adding a
 * fourth master is one more entry there (see README section in
 * docs/RECRUITMENT_SETUP.md).
 */

import type { ReactNode } from 'react';
import type { FieldDef, FieldOption } from '@/components/ui';
import type { IconName } from '@/components/layout/NavIcons';

export type Row = { id: number; isActive: boolean } & Record<string, unknown>;

/** Option lists a section's fields or columns need, loaded once per page. */
export type OptionMap = Record<string, FieldOption[]>;

export type ColumnEditor = 'text' | 'number' | 'toggle' | 'select';

export interface ListColumn {
  /** API field name (the row key it reads and writes). */
  key: string;
  label: string;
  /** Inline editor. Omit for a read-only cell. Saves on blur / change. */
  editor?: ColumnEditor;
  /** Option list name in the OptionMap, for `select`. */
  options?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  /** toggle only: words shown beside the switch, [on, off], e.g. ['Mandatory', 'Optional']. */
  toggleLabels?: [string, string];
  /** Text after a number input, e.g. "days". */
  suffix?: string;
  /** Inline validation; return the message to show next to the field, or null. */
  validate?: (value: unknown, row: Row) => string | null;
  /** Value the editor shows, when it isn't simply `row[key]` (e.g. derived from two fields). */
  value?: (row: Row) => unknown;
  /**
   * Save through another endpoint than the section's `PUT /:id`. Returns the
   * request and the fields to set on the row (the response body is not read).
   */
  save?: (row: Row, value: unknown) => { url: string; method: 'PUT' | 'PATCH' | 'POST'; body: unknown; patch: Record<string, unknown> };
  /** Read-only cell renderer. */
  render?: (row: Row, options: OptionMap) => ReactNode;
  /** Tailwind width class for the cell, e.g. "w-28". */
  width?: string;
  /** Hide below the md breakpoint. */
  hideOnMobile?: boolean;
}

/** One row of a `keyed` list: rows come from another source and join to records by `keyField`. */
export interface KeyedRow {
  key: string;
  label: string;
  group: string;
}

export interface InlineAdd {
  /** Field the typed text goes into, e.g. "documentName". */
  field: string;
  placeholder: string;
  /** Optional picker shown next to the input (type / category). Remembers the last value used. */
  picker?: { field: string; label: string; options: string };
}

export interface Starter {
  label: string;
  /** Values for the new record; gets the loaded option lists (e.g. to pick an interview type by name). */
  values: (options: OptionMap) => Record<string, unknown>;
}

export interface SectionConfig {
  key: string;
  /** Section heading on the tab. */
  title: string;
  /** Name in the left list when `title` is long, e.g. "Scoring". */
  shortTitle?: string;
  description?: string;
  /** Singular / plural noun for copy: "round" / "rounds". */
  noun: string;
  nounPlural: string;
  /** Existing list/create endpoint; `${api}/${id}` takes PUT and DELETE. */
  api: string;
  /**
   * - table: rows with inline edits, search, Active/Inactive filter, inline add row
   * - ordered: drag (or Move up/down) to reorder by `orderField`
   * - chips: compact chips with an inline add input
   * - keyed: one row per entry of `keyedRows`, record created on first edit
   * - custom: `render` draws it (for a master whose save the generic list can't do safely)
   */
  layout: 'table' | 'ordered' | 'chips' | 'keyed' | 'custom';
  /** custom only. `onChanged` reloads this section's rows (for the step card summary). */
  render?: (ctx: { canEdit: boolean; onChanged: () => void }) => ReactNode;
  /** One line next to the collapsed panel's title, e.g. "HR screening → Technical → …". */
  summaryLine?: (rows: Row[], options: OptionMap) => string;
  /** Counts toward the tab's "ready" tick. Default true. */
  countsForReady?: boolean;
  /** Cross-field drawer check: field name → message (shown under that field), or null. */
  validate?: (values: Record<string, unknown>) => Record<string, string> | null;
  /** Field shown as the row's name (chips label, drawer title). */
  nameField: string;
  /** Code column the server generates (DOC001…), shown read-only. */
  codeField?: string;
  /** Code the page must generate itself because the API does not. */
  generateCode?: (rows: Row[], attempt: number) => Record<string, unknown>;
  columns: ListColumn[];
  /** Drawer fields for add / edit. Omit to have no drawer. */
  fields?: FieldDef[];
  /** Extra values sent on every create (API-required fields the form hides). */
  createDefaults?: (rows: Row[]) => Record<string, unknown>;
  inlineAdd?: InlineAdd;
  /** ordered only: the numeric field that holds the position. */
  orderField?: string;
  /** keyed only. */
  keyedRows?: {
    load: () => Promise<KeyedRow[]>;
    /** Record field that holds KeyedRow.key, e.g. "stageCode". */
    keyField: string;
    /** Values for a record created from a keyed row. */
    toRecord: (k: KeyedRow) => Record<string, unknown>;
    /** Editing this column to empty marks the record inactive instead of saving a blank. */
    clearDeactivates?: string;
  };
  /** Search box + Active/Inactive filter above the list. */
  searchable?: boolean;
  /** DELETE allowed (chips × and the drawer's Remove button). */
  allowDelete?: boolean;
  emptyState: {
    title: string;
    description?: string;
    /** One-click starters shown in the empty state (ordered lists). */
    starters?: Starter[];
  };
  /** Option lists this section needs. */
  optionLoaders?: Record<string, () => Promise<FieldOption[]>>;
}

export interface MoreLink {
  label: string;
  href: string;
}

export interface TabConfig {
  key: string;
  label: string;
  icon: IconName;
  /** Header button for this tab, e.g. "Add round", and the section it adds to. */
  primaryAction: { label: string; section: string };
  sections: SectionConfig[];
  /** One-line summary on the step card. */
  summary: (data: Record<string, Row[]>) => string;
  /** Pages that keep their own screens, linked under the tab. */
  more?: MoreLink[];
  /** Tour copy for step 2 ("how the list works"). */
  tourListTip: string;
}
