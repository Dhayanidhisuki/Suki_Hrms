/**
 * Reporting Structure Master — visual tree & directory view of company hierarchy.
 * Features:
 * - Multi-select checkboxes for batch manager assignment
 * - Floating Bulk Assign action bar (L1 and L2 managers)
 * - Tree view with expandable/collapsible nodes & tree connectors
 * - Directory table view with search & department/status filters
 * - Single-employee quick inline editor
 * - Bulk reassign reports workflow for departing managers
 * - Rich manager options showing Name, Code, Designation & Department
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { KPIGrid, KPICard, PageHeader, Checkbox, ConfirmDialog, DataTable, FilePreviewModal, useToast, type Column } from '@/components/ui';
import { Briefcase, CircleCheck, Clock, Eye, Users } from 'lucide-react';
import Icon from '@/components/layout/NavIcons';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import OrgChartCanvas from '@/components/masters/OrgChartCanvas';
import { EMP_ID_LABEL, empId } from '@/lib/employeeId';

interface EmployeeNode {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
  reportingManagerId: number | null;
  secondReportingManagerId: number | null;
  designation: string | null;
  department: string | null;
  directReports: EmployeeNode[];
}

interface FlatEmployee {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  reportingManagerId: number | null;
  secondReportingManagerId: number | null;
  reportingManager: { id: number; firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null } | null;
  secondReportingManager: { id: number; firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null } | null;
  designation: string | null;
  department: string | null;
  directReportsCount: number;
  isManager: boolean;
}

interface ManagerOption {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  isManager: boolean;
  directReportsCount: number;
}

interface ApiResponse {
  data: EmployeeNode[];
  flat?: FlatEmployee[];
  managers?: ManagerOption[];
  stats: {
    totalEmployees: number;
    rootCount: number;
    assignedCount?: number;
    unassignedCount?: number;
    managersCount?: number;
  };
}

/** Above this many direct reports, the tree shows a "Show all N reports"
 * expander instead of always rendering the full list — otherwise one large
 * team dominates the whole screen. Only applies with no search/filter
 * active; a live search always shows every match regardless of count. */
const LARGE_TEAM_THRESHOLD = 15;

export default function ReportingStructurePage() {
  const toast = useToast();
  const [tree, setTree] = useState<EmployeeNode[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [flatList, setFlatList] = useState<FlatEmployee[]>([]);
  const [managerOptions, setManagerOptions] = useState<ManagerOption[]>([]);
  const [stats, setStats] = useState({
    totalEmployees: 0,
    rootCount: 0,
    assignedCount: 0,
    unassignedCount: 0,
    managersCount: 0,
  });

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [deptFilter, setDeptFilter] = usePersistedState('deptFilter', '');
  const [statusFilter, setStatusFilter] = usePersistedState<'ALL' | 'MANAGERS' | 'ASSIGNED' | 'UNASSIGNED'>('statusFilter', 'ALL');
  const [viewMode, setViewMode] = usePersistedState<'chart' | 'tree' | 'table'>('viewMode', 'chart');
  const [tablePage, setTablePage] = useState(1);
  const tablePager = usePageSize(20);
  const [expandedNodes, setExpandedNodes] = useState<Set<number>>(new Set());
  // Manager ids whose direct-report list has been expanded past the
  // LARGE_TEAM_THRESHOLD cap via "Show all N reports".
  const [expandedReportLists, setExpandedReportLists] = useState<Set<number>>(new Set());

  // Multi-select state for bulk assignment
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkManagerId, setBulkManagerId] = useState<string>('');
  const [bulkSecondManagerId, setBulkSecondManagerId] = useState<string>('');
  const [submittingBulk, setSubmittingBulk] = useState(false);
  const [confirmUnassignOpen, setConfirmUnassignOpen] = useState(false);

  // Single edit modal/state
  const [editingEmployee, setEditingEmployee] = useState<FlatEmployee | null>(null);
  const [editManagerId, setEditManagerId] = useState<string>('');
  const [editSecondManagerId, setEditSecondManagerId] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Bulk Reassign Drawer
  const [showReassign, setShowReassign] = useState(false);
  const [reassignOld, setReassignOld] = useState<string>('');
  const [reassignNew, setReassignNew] = useState<string>('');
  const [reassigning, setReassigning] = useState(false);

  const fetchHierarchy = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/masters/reporting-structure');
      if (!res.ok) throw new Error('Failed to load reporting structure');
      const json: ApiResponse = await res.json();

      setTree(json.data || []);
      setStats({
        totalEmployees: json.stats.totalEmployees || 0,
        rootCount: json.stats.rootCount || 0,
        assignedCount: json.stats.assignedCount ?? ((json.stats.totalEmployees || 0) - (json.stats.rootCount || 0)),
        unassignedCount: json.stats.unassignedCount ?? (json.stats.rootCount || 0),
        managersCount: json.stats.managersCount || 0,
      });

      if (json.flat) {
        setFlatList(json.flat);
      }
      if (json.managers) {
        setManagerOptions(json.managers);
      }

      // Start fully collapsed — at real company scale, auto-expanding every
      // node (or even every root's whole subtree) means the first render
      // tries to draw the entire org chart open. A search/filter still
      // reveals its matches (see searchRevealIds below); this only affects
      // what's open with no search active.
      setExpandedNodes(new Set());
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch hierarchy';
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchHierarchy();
  }, [fetchHierarchy]);

  // Unique departments for filter dropdown
  const departments = useMemo(() => {
    const set = new Set<string>();
    flatList.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    return Array.from(set).sort();
  }, [flatList]);

  // Expand / Collapse toggles
  const toggleNode = (id: number) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => {
    const all = new Set<number>();
    flatList.filter((e) => e.directReportsCount > 0).forEach((e) => all.add(e.id));
    setExpandedNodes(all);
  };

  const collapseAll = () => {
    setExpandedNodes(new Set());
  };

  // Checkbox Selection
  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      const visibleIds = filteredFlatList.map((e) => e.id);
      setSelectedIds(new Set(visibleIds));
    } else {
      setSelectedIds(new Set());
    }
  };

  // Filtered Flat List for Table & Tree checks
  const filteredFlatList = useMemo(() => {
    return flatList.filter((emp) => {
      if (deptFilter && emp.department !== deptFilter) return false;

      if (statusFilter === 'MANAGERS' && !emp.isManager) return false;
      if (statusFilter === 'ASSIGNED' && emp.reportingManagerId === null) return false;
      if (statusFilter === 'UNASSIGNED' && emp.reportingManagerId !== null) return false;

      if (search) {
        const q = search.toLowerCase();
        const matchName = emp.fullName.toLowerCase().includes(q);
        const matchCode = emp.employeeCode.toLowerCase().includes(q) || (emp.oldEmployeeCode?.toLowerCase().includes(q) ?? false);
        const matchDesig = emp.designation?.toLowerCase().includes(q) ?? false;
        const matchDept = emp.department?.toLowerCase().includes(q) ?? false;
        const matchMgr = emp.reportingManager
          ? `${emp.reportingManager.firstName} ${emp.reportingManager.lastName}`.toLowerCase().includes(q)
          : false;
        if (!matchName && !matchCode && !matchDesig && !matchDept && !matchMgr) return false;
      }

      return true;
    });
  }, [flatList, deptFilter, statusFilter, search]);

  /**
   * Exports exactly what the user is looking at — the filtered list, not the
   * whole company — so an export taken after narrowing to one department
   * contains that department. Quotes are doubled and every field is wrapped,
   * because names and designations legitimately contain commas.
   */
  const buildCsvBlob = useCallback(() => {
    const headers = [
      EMP_ID_LABEL, 'Employee Name', 'Designation', 'Department',
      'Reporting Manager', 'Second Reporting Manager', 'Direct Reports', 'Is Manager',
    ];
    const cell = (v: string | number | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredFlatList.map((e) => [
      cell(empId(e)),
      cell(e.fullName),
      cell(e.designation),
      cell(e.department),
      cell(e.reportingManager ? `${e.reportingManager.firstName} ${e.reportingManager.lastName}` : ''),
      cell(e.secondReportingManager ? `${e.secondReportingManager.firstName} ${e.secondReportingManager.lastName}` : ''),
      cell(e.directReportsCount),
      cell(e.isManager ? 'Yes' : 'No'),
    ].join(','));

    // BOM so Excel opens non-ASCII names correctly instead of mojibake.
    return new Blob(['\ufeff' + [headers.map(cell).join(','), ...rows].join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
  }, [filteredFlatList]);

  // Export saves the file above; Preview (in the header) shows the same blob first.
  const handleExportCsv = useCallback(() => {
    if (filteredFlatList.length === 0) {
      toast.warning('Nothing to export for the current filters');
      return;
    }
    const blob = buildCsvBlob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `reporting-structure-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
    toast.success(`Exported ${filteredFlatList.length} row${filteredFlatList.length === 1 ? '' : 's'}`);
  }, [filteredFlatList, toast, buildCsvBlob]);

  // The chart thinks in "collapsed", the tree in "expanded". Deriving one from
  // the other keeps a single source of truth, so collapsing a branch in one
  // view is already collapsed when you switch to the other.
  const collapsedIds = useMemo(() => {
    const out = new Set<number>();
    for (const e of flatList) {
      if (e.directReportsCount > 0 && !expandedNodes.has(e.id)) out.add(e.id);
    }
    return out;
  }, [flatList, expandedNodes]);

  const visibleIdSet = useMemo(() => new Set(filteredFlatList.map((e) => e.id)), [filteredFlatList]);

  const isTreeMatch = useCallback((node: EmployeeNode): boolean => {
    if (visibleIdSet.has(node.id)) return true;
    return node.directReports.some(isTreeMatch);
  }, [visibleIdSet]);

  const isFiltering = Boolean(search || deptFilter || statusFilter !== 'ALL');

  // While a search/filter is active, auto-expand every node that has a
  // matching descendant — otherwise a match hidden under a collapsed
  // ancestor is invisible even though the search found it. Doesn't touch
  // expandedNodes itself, so clearing the search reverts to whatever the
  // user had manually expanded before searching.
  const searchRevealIds = useMemo(() => {
    if (!isFiltering) return new Set<number>();
    const reveal = new Set<number>();
    const walk = (node: EmployeeNode): boolean => {
      const childMatch = node.directReports.map(walk).some(Boolean);
      const selfMatch = visibleIdSet.has(node.id);
      if (childMatch) reveal.add(node.id);
      return selfMatch || childMatch;
    };
    tree.forEach(walk);
    return reveal;
  }, [isFiltering, tree, visibleIdSet]);

  // Bulk Assignment Handler
  const handleBulkAssign = async () => {
    if (selectedIds.size === 0) return;
    if (!bulkManagerId) {
      toast.warning('Please select a Reporting Manager to assign');
      return;
    }

    const mgrIdNum = Number(bulkManagerId);
    if (selectedIds.has(mgrIdNum)) {
      toast.warning('One of the selected employees cannot be their own manager. Please uncheck them first.');
      return;
    }

    setSubmittingBulk(true);
    try {
      const res = await fetch('/api/masters/reporting-structure', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeIds: Array.from(selectedIds),
          reportingManagerId: mgrIdNum,
          secondReportingManagerId: bulkSecondManagerId ? Number(bulkSecondManagerId) : undefined,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update manager assignments');

      toast.success(json.message || `Assigned manager to ${selectedIds.size} employees`);
      setSelectedIds(new Set());
      setBulkManagerId('');
      setBulkSecondManagerId('');
      await fetchHierarchy();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error assigning managers';
      toast.error(msg);
    } finally {
      setSubmittingBulk(false);
    }
  };

  // Bulk Unassign / Remove Manager
  const handleBulkUnassign = async () => {
    setSubmittingBulk(true);
    try {
      const res = await fetch('/api/masters/reporting-structure', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeIds: Array.from(selectedIds),
          reportingManagerId: null,
          secondReportingManagerId: null,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to unassign managers');

      toast.success(`Unassigned managers for ${selectedIds.size} employee(s)`);
      setSelectedIds(new Set());
      await fetchHierarchy();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error unassigning managers';
      toast.error(msg);
    } finally {
      setSubmittingBulk(false);
    }
  };

  // Single Edit
  const openEditModal = (empId: number) => {
    const found = flatList.find((e) => e.id === empId);
    if (!found) return;
    setEditingEmployee(found);
    setEditManagerId(found.reportingManagerId ? String(found.reportingManagerId) : '');
    setEditSecondManagerId(found.secondReportingManagerId ? String(found.secondReportingManagerId) : '');
  };

  const handleSaveSingleEdit = async () => {
    if (!editingEmployee) return;
    setSavingEdit(true);
    try {
      const res = await fetch('/api/masters/reporting-structure', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updates: [{
            employeeId: editingEmployee.id,
            reportingManagerId: editManagerId ? Number(editManagerId) : null,
            secondReportingManagerId: editSecondManagerId ? Number(editSecondManagerId) : null,
          }],
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update employee');

      toast.success(`Updated reporting manager for ${editingEmployee.fullName}`);
      setEditingEmployee(null);
      await fetchHierarchy();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update';
      toast.error(msg);
    } finally {
      setSavingEdit(false);
    }
  };

  // Bulk Reassign for Departing Managers
  const handleReassignDeparting = async () => {
    if (!reassignOld) {
      toast.warning('Please select the departing manager');
      return;
    }
    setReassigning(true);
    try {
      const res = await fetch('/api/masters/reporting-structure/reassign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          oldManagerId: Number(reassignOld),
          newManagerId: reassignNew ? Number(reassignNew) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to reassign reports');

      toast.success(json.message || 'Direct reports reassigned successfully');
      setReassignOld('');
      setReassignNew('');
      setShowReassign(false);
      await fetchHierarchy();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to reassign';
      toast.error(msg);
    } finally {
      setReassigning(false);
    }
  };

  // Helper for rendering initials avatar
  const renderAvatar = (name: string, isMgr: boolean) => {
    // split on whitespace runs: a name like "Kishore  G" (trailing space in
    // the stored firstName) must not produce an empty part — ''.charAt(0)
    // is undefined and the initials render as "KUNDEFINED".
    const parts = name.trim().split(/\s+/).filter(Boolean);
    const initials = parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : name.slice(0, 2);
    return (
      <div
        className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0"
        style={
          isMgr
            ? { backgroundColor: 'var(--primary)', color: '#fff' }
            : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }
        }
      >
        {initials.toUpperCase()}
      </div>
    );
  };

  // Recursive Tree Node Renderer
  const renderTreeNode = (node: EmployeeNode, depth: number = 0): React.ReactNode => {
    if (!isTreeMatch(node)) return null;

    const hasReports = node.directReports.length > 0;
    const isExpanded = expandedNodes.has(node.id) || searchRevealIds.has(node.id);
    const isSelected = selectedIds.has(node.id);
    const isUnassignedRoot = depth === 0 && node.reportingManagerId === null;
    const fullName = `${node.firstName} ${node.lastName}`.trim();

    return (
      <div key={node.id} className="relative">
        {/* Node Card */}
        <div
          className="flex items-center gap-3 py-2.5 px-3 rounded-lg border transition-all mb-1.5"
          style={{
            marginLeft: `${depth * 28}px`,
            backgroundColor: isSelected ? 'var(--primary-light)' : isUnassignedRoot ? 'var(--color-warning-bg)' : 'var(--bg-card)',
            borderColor: isSelected ? 'var(--primary)' : isUnassignedRoot ? 'var(--color-warning)' : 'var(--border-main)',
          }}
        >
          {/* Depth connector indent line indicator */}
          {depth > 0 && (
            <div className="absolute -left-3.5 top-1/2 w-3.5 h-px" style={{ backgroundColor: 'var(--border-main)' }} />
          )}

          {/* Expand/Collapse Toggle Button */}
          {hasReports ? (
            <button
              onClick={() => toggleNode(node.id)}
              className="w-5 h-5 flex items-center justify-center rounded shrink-0 transition"
              style={{ color: 'var(--text-muted)' }}
              title={isExpanded ? 'Collapse team' : 'Expand team'}
            >
              <Icon name="chevron" size={14} style={{ transform: isExpanded ? 'rotate(90deg)' : undefined }} />
            </button>
          ) : (
            <div className="w-5 h-5 flex items-center justify-center text-xs shrink-0" style={{ color: 'var(--text-muted)' }}>
              •
            </div>
          )}

          {/* Selection Checkbox */}
          <Checkbox
            checked={isSelected}
            onChange={() => toggleSelect(node.id)}
          />

          {/* Avatar */}
          {renderAvatar(fullName, hasReports)}

          {/* Employee Info */}
          <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
            <span className="font-medium text-sm truncate" style={{ color: 'var(--text-primary)' }}>
              {fullName}
            </span>
            <span className="text-xs font-mono px-1.5 py-0.5 rounded" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
              {empId(node)}
            </span>

            {node.designation && (
              <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
                {node.designation}
              </span>
            )}

            {node.department && (
              <span className="text-xs hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
                · {node.department}
              </span>
            )}

            {isUnassignedRoot && (
              <span className="text-xs px-2 py-0.5 rounded-full font-medium shrink-0" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}>
                No manager
              </span>
            )}

            {hasReports && (
              <span
                className="text-xs px-2 py-0.5 rounded-full font-medium shrink-0 border"
                style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)', borderColor: 'var(--primary)' }}
              >
                {node.directReports.length} direct report{node.directReports.length > 1 ? 's' : ''}
              </span>
            )}
          </div>

          {/* Quick Edit Action */}
          <button
            onClick={() => openEditModal(node.id)}
            className="text-xs px-2.5 py-1 rounded border border-transparent transition shrink-0"
            style={{ color: 'var(--primary)' }}
          >
            Edit Manager
          </button>
        </div>

        {/* Child nodes */}
        {hasReports && isExpanded && (() => {
          const capped = !isFiltering && node.directReports.length > LARGE_TEAM_THRESHOLD && !expandedReportLists.has(node.id);
          const visibleChildren = capped ? node.directReports.slice(0, LARGE_TEAM_THRESHOLD) : node.directReports;
          return (
            <div className="border-l ml-4 pl-1" style={{ borderColor: 'var(--border-main)' }}>
              {visibleChildren.map((child) => renderTreeNode(child, depth + 1))}
              {capped && (
                <button
                  onClick={() => setExpandedReportLists((prev) => new Set(prev).add(node.id))}
                  className="text-xs font-medium px-3 py-1.5 rounded-lg border ml-1 mt-1 mb-1.5"
                  style={{ color: 'var(--primary)', borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
                >
                  Show all {node.directReports.length} reports
                </button>
              )}
            </div>
          );
        })()}
      </div>
    );
  };

  const allVisibleSelected = filteredFlatList.length > 0 && filteredFlatList.every((e) => selectedIds.has(e.id));
  const someVisibleSelected = filteredFlatList.some((e) => selectedIds.has(e.id)) && !allVisibleSelected;

  const selectStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' };

  // Directory Table pagination — client-side, over the already-filtered list
  // (flatList is fetched in full up front, same as the tree). Bounded to
  // filteredFlatList.length so switching filters can't strand tablePage past
  // the last real page.
  // Rows per page from the table's picker; 0 (All) shows the whole filtered list.
  const TABLE_PAGE_SIZE = tablePager.pageSize === 0 ? Math.max(1, filteredFlatList.length) : tablePager.pageSize;
  const tableTotalPages = Math.max(1, Math.ceil(filteredFlatList.length / TABLE_PAGE_SIZE));
  const effectiveTablePage = Math.min(tablePage, tableTotalPages);
  const pagedFlatList = filteredFlatList.slice((effectiveTablePage - 1) * TABLE_PAGE_SIZE, effectiveTablePage * TABLE_PAGE_SIZE);
  const tablePagination = { page: effectiveTablePage, limit: TABLE_PAGE_SIZE, total: filteredFlatList.length, totalPages: tableTotalPages };

  // DataTable's own header checkbox is scoped to the current page (its
  // "select all" only ever sees the `data` slice we hand it) — the separate
  // "Select all N filtered" control above the table (existing behavior,
  // unchanged) is what selects across every page. Two distinct, clearly
  // different scopes rather than one ambiguous "select all".
  const handleToggleAllOnPage = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      pagedFlatList.forEach((row) => (checked ? next.add(row.id) : next.delete(row.id)));
      return next;
    });
  };

  // Spells out what "N selected" actually covers, since with pagination now
  // in place that's genuinely ambiguous — bulk-assigning without knowing
  // whether it's this page or every filtered row risks reassigning the
  // wrong (or an incomplete) set of people.
  const selectionScopeLabel = (() => {
    const n = selectedIds.size;
    const allFilteredSelected = filteredFlatList.length > 0 && n === filteredFlatList.length && filteredFlatList.every((e) => selectedIds.has(e.id));
    if (allFilteredSelected) return `All ${n} matching employees selected`;
    const allOnPageSelected = viewMode === 'table' && pagedFlatList.length > 0 && n === pagedFlatList.length && pagedFlatList.every((e) => selectedIds.has(e.id));
    if (allOnPageSelected) return `${n} selected on this page`;
    return `${n} selected`;
  })();

  const directoryColumns: Column<FlatEmployee>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (emp) => (
        <div className="flex items-center gap-2.5">
          {renderAvatar(emp.fullName, emp.isManager)}
          <div>
            <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{emp.fullName}</div>
            <div className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>{empId(emp)}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'designation',
      label: 'Designation & Dept',
      render: (emp) => (
        <div className="space-y-0.5">
          {emp.designation ? (
            <span className="inline-block text-xs font-medium px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
              {emp.designation}
            </span>
          ) : (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Not assigned</span>
          )}
          {emp.department && <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{emp.department}</div>}
        </div>
      ),
    },
    {
      key: 'manager1',
      label: 'Reporting Manager (L1)',
      render: (emp) =>
        emp.reportingManager ? (
          <div className="text-xs">
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              {emp.reportingManager.firstName} {emp.reportingManager.lastName}
            </span>
            <span className="font-mono ml-1" style={{ color: 'var(--text-muted)' }}>({empId(emp.reportingManager)})</span>
          </div>
        ) : (
          <span className="text-xs font-medium px-2 py-0.5 rounded-full border" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', borderColor: 'var(--color-warning)' }}>
            Root Manager (None)
          </span>
        ),
    },
    {
      key: 'manager2',
      label: '2nd Manager (L2)',
      render: (emp) =>
        emp.secondReportingManager ? (
          <div className="text-xs">
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              {emp.secondReportingManager.firstName} {emp.secondReportingManager.lastName}
            </span>
            <span className="font-mono ml-1" style={{ color: 'var(--text-muted)' }}>({empId(emp.secondReportingManager)})</span>
          </div>
        ) : (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: 'directReportsCount',
      label: 'Direct Reports',
      className: 'text-center',
      render: (emp) =>
        emp.directReportsCount > 0 ? (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)', borderColor: 'var(--primary)' }}>
            {emp.directReportsCount} reports
          </span>
        ) : (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Organization" />

      <PageHeader
        title="Reporting Structure"
        description="Manage organizational hierarchy, team leads, and reporting managers across all departments."
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              onClick={() => setShowReassign(!showReassign)}
              className="px-3.5 py-2 text-sm font-medium rounded-lg border shadow-sm transition flex items-center gap-1.5"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
            >
              <Icon name="swap" size={16} />
              <span>{showReassign ? 'Close Reassign' : 'Bulk Reassign Reports'}</span>
            </button>

            <button
              onClick={() => setPreviewOpen(true)}
              disabled={filteredFlatList.length === 0}
              className="px-3.5 py-2 text-sm font-medium rounded-lg border shadow-sm transition flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
            >
              <Eye size={16} />
              <span>Preview</span>
            </button>
            {previewOpen && (
              <FilePreviewModal
                open
                onClose={() => setPreviewOpen(false)}
                title="Reporting Structure — export"
                source={() => Promise.resolve(buildCsvBlob())}
                fileName={`reporting-structure-${new Date().toISOString().slice(0, 10)}.csv`}
              />
            )}

            <button
              onClick={handleExportCsv}
              className="px-3.5 py-2 text-sm font-medium rounded-lg border shadow-sm transition flex items-center gap-1.5"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
            >
              <Icon name="download" size={16} />
              <span>Export</span>
            </button>

            <button
              onClick={fetchHierarchy}
              className="px-3 py-2 text-sm font-medium rounded-lg border transition flex items-center gap-1.5"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
              title="Refresh"
            >
              <Icon name="refresh" size={14} />
              Refresh
            </button>
          </div>
        }
      />

      {/* KPI Stats Overview */}
      <KPIGrid columns={4}>
        <KPICard
          label="Total Employees"
          value={stats.totalEmployees}
          tone="info"
          icon={<Users />}
          subtitle="Active in company"
        />
        <KPICard
          label="Reports Assigned"
          value={stats.assignedCount}
          tone="success"
          icon={<CircleCheck />}
          badge={
            stats.totalEmployees > 0
              ? `${((stats.assignedCount / stats.totalEmployees) * 100).toFixed(1)}%`
              : undefined
          }
          subtitle="Has L1 reporting manager"
        />
        <KPICard
          label="Root / Unassigned"
          value={stats.unassignedCount}
          tone="warning"
          icon={<Clock />}
          // Drawn in its tone and given an action only when there is actually
          // something to fix — a zero here is good news, not a warning.
          highlight={stats.unassignedCount > 0}
          subtitle="No reporting manager"
          action={
            stats.unassignedCount > 0
              ? {
                  label: `Resolve (${stats.unassignedCount})`,
                  onClick: () => {
                    setStatusFilter('UNASSIGNED');
                    setViewMode('table');
                  },
                }
              : undefined
          }
        />
        <KPICard
          label="Active Managers"
          value={stats.managersCount}
          tone="info"
          icon={<Briefcase />}
          subtitle="Employees leading teams"
        />
      </KPIGrid>

      {/* Collapsible Bulk Reassign Reports Drawer */}
      {showReassign && (
        <div className="rounded-xl p-5 shadow-sm space-y-4 border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-base font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                <Icon name="swap" size={16} /> Reassign Reports for Departing / Transitioning Manager
              </h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Automatically transfers all direct reports from one manager to another in a single atomic action.
              </p>
            </div>
            <button
              onClick={() => setShowReassign(false)}
              style={{ color: 'var(--text-muted)' }}
              aria-label="Close"
            >
              <Icon name="close" size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                Departing / Previous Manager
              </label>
              <select
                value={reassignOld}
                onChange={(e) => setReassignOld(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                style={selectStyle}
              >
                <option value="">— Select Departing Manager —</option>
                {managerOptions
                  .filter((m) => m.directReportsCount > 0)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName} ({empId(m)}) — {m.directReportsCount} reports ({m.designation || 'Staff'})
                    </option>
                  ))}
              </select>
            </div>

            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                New Reporting Manager
              </label>
              <select
                value={reassignNew}
                onChange={(e) => setReassignNew(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                style={selectStyle}
              >
                <option value="">— Unassign (Make Root Employees) —</option>
                {managerOptions
                  .filter((m) => String(m.id) !== reassignOld)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName} ({empId(m)}) — {m.designation || 'Staff'} · {m.department || ''}
                    </option>
                  ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <button
                onClick={handleReassignDeparting}
                disabled={!reassignOld || reassigning}
                className="w-full font-medium text-sm px-4 py-2 rounded-lg transition shadow-sm disabled:opacity-50"
                style={{ backgroundColor: 'var(--color-danger)', color: '#fff' }}
              >
                {reassigning ? 'Reassigning…' : 'Reassign All'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating / Sticky Bulk Assign Action Bar */}
      {selectedIds.size > 0 && (
        <div className="sticky top-4 z-40 rounded-xl p-4 shadow-2xl border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--primary)' }}>
          <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="text-white text-xs font-bold px-2.5 py-1 rounded-full" style={{ backgroundColor: 'var(--primary)' }}>
                {selectionScopeLabel}
              </span>
              <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                Bulk Assign Manager to selected employees:
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
              {/* Manager 1 Select */}
              <div className="min-w-[240px] flex-1 lg:flex-initial">
                <select
                  value={bulkManagerId}
                  onChange={(e) => setBulkManagerId(e.target.value)}
                  className="w-full rounded-lg border px-3 py-1.5 text-xs focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                  style={selectStyle}
                >
                  <option value="">— Select Reporting Manager (L1) —</option>
                  {managerOptions
                    .filter((m) => !selectedIds.has(m.id))
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({empId(m)}) — {m.designation || 'Staff'} · {m.department || ''}
                      </option>
                    ))}
                </select>
              </div>

              {/* Manager 2 Select */}
              <div className="min-w-[200px] flex-1 lg:flex-initial">
                <select
                  value={bulkSecondManagerId}
                  onChange={(e) => setBulkSecondManagerId(e.target.value)}
                  className="w-full rounded-lg border px-3 py-1.5 text-xs focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                  style={selectStyle}
                >
                  <option value="">— Optional: 2nd Manager (L2) —</option>
                  {managerOptions
                    .filter((m) => !selectedIds.has(m.id) && String(m.id) !== bulkManagerId)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({empId(m)}) — {m.designation || 'Staff'}
                      </option>
                    ))}
                </select>
              </div>

              {/* Action Buttons */}
              <button
                onClick={handleBulkAssign}
                disabled={submittingBulk || !bulkManagerId}
                className="text-white text-xs font-semibold px-4 py-2 rounded-lg transition shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                style={{ backgroundColor: 'var(--primary)' }}
              >
                {submittingBulk ? 'Assigning…' : '✓ Assign Manager'}
              </button>

              <button
                onClick={() => setConfirmUnassignOpen(true)}
                disabled={submittingBulk}
                className="text-xs font-medium px-3 py-2 rounded-lg border transition disabled:opacity-50"
                style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)', borderColor: 'var(--color-danger)' }}
              >
                Unassign
              </button>

              <button
                onClick={() => setSelectedIds(new Set())}
                className="text-xs px-2 py-2"
                style={{ color: 'var(--text-muted)' }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace Card */}
      <div className="rounded-xl border shadow-sm overflow-hidden" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
        {/* Controls Toolbar */}
        <div className="p-4 border-b flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
          {/* Left: Search & Filter */}
          <div className="flex items-center gap-2 flex-1 flex-wrap">
            <div className="relative min-w-[240px] flex-1 max-w-sm">
              <input
                type="text"
                placeholder="Search employee, designation, code..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setTablePage(1); }}
                className="w-full pl-9 pr-8 py-1.5 text-sm rounded-lg border focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                style={selectStyle}
              />
              <span className="absolute left-2.5 top-1.5" style={{ color: 'var(--text-muted)' }}>
                <Icon name="search" size={16} />
              </span>
              {search && (
                <button
                  onClick={() => { setSearch(''); setTablePage(1); }}
                  className="absolute right-2.5 top-1.5"
                  style={{ color: 'var(--text-muted)' }}
                  aria-label="Clear search"
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>

            {/* Department Filter */}
            <select
              value={deptFilter}
              onChange={(e) => { setDeptFilter(e.target.value); setTablePage(1); }}
              className="rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none"
              style={selectStyle}
            >
              <option value="">All Departments ({departments.length})</option>
              {departments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value as typeof statusFilter); setTablePage(1); }}
              className="rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none"
              style={selectStyle}
            >
              <option value="ALL">All Hierarchy Status</option>
              <option value="MANAGERS">Managers Only (Lead Teams)</option>
              <option value="ASSIGNED">Has Manager Assigned</option>
              <option value="UNASSIGNED">Root / No Manager</option>
            </select>
          </div>

          {/* Right: View Toggle & Tree Tools */}
          <div className="flex items-center gap-2 justify-between md:justify-end">
            {(viewMode === 'tree' || viewMode === 'chart') && (
              <div className="flex items-center gap-1.5 text-xs mr-2" style={{ color: 'var(--text-muted)' }}>
                <button
                  onClick={expandAll}
                  className="px-2 py-1 rounded border transition"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
                >
                  Expand All
                </button>
                <button
                  onClick={collapseAll}
                  className="px-2 py-1 rounded border transition"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
                >
                  Collapse All
                </button>
              </div>
            )}

            {/* Select All Checkbox Button */}
            <label
              className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded border cursor-pointer"
              style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
              title="Selects every filtered employee, not just the ones currently visible on screen"
            >
              <Checkbox
                checked={allVisibleSelected}
                indeterminate={someVisibleSelected}
                onChange={handleSelectAll}
              />
              <span>Select all {filteredFlatList.length} filtered</span>
            </label>

            {/* View Mode Switch */}
            <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
              <button
                onClick={() => setViewMode('chart')}
                className="px-3 py-1 text-xs font-medium rounded-md transition flex items-center gap-1.5"
                style={
                  viewMode === 'chart'
                    ? { backgroundColor: 'var(--primary)', color: '#fff' }
                    : { color: 'var(--text-muted)' }
                }
              >
                <Icon name="view" size={14} />
                Org Chart
              </button>
              <button
                onClick={() => setViewMode('tree')}
                className="px-3 py-1 text-xs font-medium rounded-md transition flex items-center gap-1.5"
                style={
                  viewMode === 'tree'
                    ? { backgroundColor: 'var(--primary)', color: '#fff' }
                    : { color: 'var(--text-muted)' }
                }
              >
                <Icon name="tree" size={14} />
                Tree View
              </button>
              <button
                onClick={() => setViewMode('table')}
                className="px-3 py-1 text-xs font-medium rounded-md transition flex items-center gap-1.5"
                style={
                  viewMode === 'table'
                    ? { backgroundColor: 'var(--primary)', color: '#fff' }
                    : { color: 'var(--text-muted)' }
                }
              >
                <Icon name="table" size={14} />
                Directory Table
              </button>
            </div>
          </div>
        </div>

        {/* Content Display */}
        <div className="p-4 min-h-[400px]">
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <div className="w-8 h-8 border-2 rounded-full animate-spin mb-3" style={{ borderColor: 'var(--primary)', borderTopColor: 'transparent' }} />
              <p className="text-sm">Loading company hierarchy…</p>
            </div>
          ) : filteredFlatList.length === 0 ? (
            <div className="py-16 text-center" style={{ color: 'var(--text-muted)' }}>
              <p className="text-base font-medium" style={{ color: 'var(--text-primary)' }}>No matching employees found</p>
              <p className="text-xs mt-1">
                Try clearing search query or adjusting department/status filters.
              </p>
            </div>
          ) : viewMode === 'chart' ? (
            /* VISUAL ORG CHART */
            <OrgChartCanvas
              roots={tree}
              collapsed={collapsedIds}
              onToggle={toggleNode}
              onNodeAction={(n) => openEditModal(n.id)}
            />
          ) : viewMode === 'tree' ? (
            /* TREE VIEW */
            <div className="space-y-1">
              {tree.map((rootNode) => renderTreeNode(rootNode, 0))}
            </div>
          ) : (
            /* DIRECTORY TABLE VIEW */
            <DataTable<FlatEmployee>
              columns={directoryColumns}
              data={pagedFlatList}
              pagination={tablePagination}
              onPageChange={setTablePage}
              pageSize={tablePager.pageSize}
              onPageSizeChange={(n) => { tablePager.setPageSize(n); setTablePage(1); }}
              rowKey={(emp) => emp.id}
              selectedKeys={selectedIds}
              onToggleRow={(emp) => toggleSelect(emp.id)}
              onToggleAll={handleToggleAllOnPage}
              onEdit={(emp) => openEditModal(emp.id)}
              emptyMessage="No matching employees found."
            />
          )}
        </div>
      </div>

      {/* Single Employee Edit Modal */}
      {editingEmployee && (
        <div className="fixed inset-0 backdrop-blur-xs flex items-center justify-center p-4 z-50" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <div className="rounded-xl max-w-lg w-full shadow-2xl border p-6 space-y-5" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
            <div className="flex items-start justify-between border-b pb-3" style={{ borderColor: 'var(--border-main)' }}>
              <div>
                <h3 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  Update Reporting Manager
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Set Level 1 and Level 2 managers for {editingEmployee.fullName} ({empId(editingEmployee)})
                </p>
              </div>
              <button
                onClick={() => setEditingEmployee(null)}
                style={{ color: 'var(--text-muted)' }}
                aria-label="Close"
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            <div className="space-y-4">
              {/* Employee Summary Card */}
              <div className="p-3 rounded-lg border flex items-center gap-3" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)' }}>
                {renderAvatar(editingEmployee.fullName, editingEmployee.isManager)}
                <div>
                  <div className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>{editingEmployee.fullName}</div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {editingEmployee.designation || 'Staff'} · {editingEmployee.department || 'General'}
                  </div>
                </div>
              </div>

              {/* Level 1 Manager */}
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                  Reporting Manager (Level 1)
                </label>
                <select
                  value={editManagerId}
                  onChange={(e) => setEditManagerId(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-sm focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                  style={selectStyle}
                >
                  <option value="">— No Manager (Top Level / Root) —</option>
                  {managerOptions
                    .filter((m) => m.id !== editingEmployee.id)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({empId(m)}) — {m.designation || 'Staff'} · {m.department || ''}
                      </option>
                    ))}
                </select>
              </div>

              {/* Level 2 Manager */}
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                  Second Reporting Manager (Level 2 / Skip-Level)
                </label>
                <select
                  value={editSecondManagerId}
                  onChange={(e) => setEditSecondManagerId(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-sm focus:ring-2 focus:ring-[var(--primary)] focus:outline-none"
                  style={selectStyle}
                >
                  <option value="">— No 2nd Manager —</option>
                  {managerOptions
                    .filter((m) => m.id !== editingEmployee.id && String(m.id) !== editManagerId)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({empId(m)}) — {m.designation || 'Staff'} · {m.department || ''}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t" style={{ borderColor: 'var(--border-main)' }}>
              <button
                type="button"
                onClick={() => setEditingEmployee(null)}
                className="px-4 py-2 text-sm font-medium rounded-lg transition"
                style={{ color: 'var(--text-muted)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSingleEdit}
                disabled={savingEdit}
                className="px-5 py-2 text-sm text-white font-medium rounded-lg shadow-sm transition disabled:opacity-50"
                style={{ backgroundColor: 'var(--primary)' }}
              >
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        title="Remove Manager Assignment"
        message={`Are you sure you want to remove manager assignment from ${selectedIds.size} selected employee(s)? They will become Root employees.`}
        confirmLabel={submittingBulk ? 'Removing…' : 'Remove Assignment'}
        isOpen={confirmUnassignOpen}
        onConfirm={() => {
          setConfirmUnassignOpen(false);
          handleBulkUnassign();
        }}
        onClose={() => setConfirmUnassignOpen(false)}
      />
    </div>
  );
}
