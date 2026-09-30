/**
 * Organization Chart — visual box-and-line org chart with headcount and
 * salary cost per node. Drill down by clicking a node to expand/collapse.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button, EmptyState, KPIGrid, KPICard, PageHeader, SectionCard, Spinner } from '@/components/ui';

interface OrgNode {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation: string | null;
  department: string | null;
  grossSalary: number | null;
  headcount: number;
  totalSalaryCost: number;
  children: OrgNode[];
}

function formatCurrency(n: number): string {
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(2)} L`;
  return `₹${n.toLocaleString('en-IN')}`;
}

function OrgBox({ node, depth, expanded, onToggle }: {
  node: OrgNode;
  depth: number;
  expanded: Set<number>;
  onToggle: (id: number) => void;
}) {
  const isExpanded = expanded.has(node.id);
  const hasChildren = node.children.length > 0;
  const fullName = `${node.firstName} ${node.lastName}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div
        onClick={() => hasChildren && onToggle(node.id)}
        style={{
          border: '1px solid var(--border-main)',
          borderRadius: 10,
          padding: '10px 14px',
          minWidth: 180,
          maxWidth: 240,
          textAlign: 'center',
          cursor: hasChildren ? 'pointer' : 'default',
          background: depth === 0 ? 'var(--primary-light)' : 'var(--bg-card)',
          boxShadow: '0 1px 2px var(--border-main)',
          marginBottom: 8,
        }}
      >
        <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)' }}>{fullName}</div>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{node.designation ?? '—'}</div>
        {node.department && (
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{node.department}</div>
        )}
        <div style={{ fontSize: 10, color: 'var(--color-info)', marginTop: 4 }}>
          {node.headcount > 0 ? `${node.headcount} reports` : 'No direct reports'}
        </div>
        {node.totalSalaryCost > 0 && (
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            Cost: {formatCurrency(node.totalSalaryCost)}
          </div>
        )}
        {hasChildren && (
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
            {isExpanded ? '▼ collapse' : '▶ expand'}
          </div>
        )}
      </div>

      {hasChildren && isExpanded && (
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
          {node.children.map((child) => (
            <OrgBox
              key={child.id}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              onToggle={onToggle}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function OrganizationChartPage() {
  const [tree, setTree] = useState<OrgNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [totalHeadcount, setTotalHeadcount] = useState(0);
  const [totalCost, setTotalCost] = useState(0);

  const fetchTree = useCallback(async () => {
    setLoading(true);
    const res = await fetch('/api/admin/organization-chart');
    const json = await res.json();
    setTree(json.data ?? []);

    // Compute totals
    let headcount = 0;
    let cost = 0;
    function countAll(nodes: OrgNode[]) {
      for (const n of nodes) {
        headcount++;
        cost += n.grossSalary ?? 0;
        countAll(n.children);
      }
    }
    countAll(json.data ?? []);
    setTotalHeadcount(headcount);
    setTotalCost(cost);
    setLoading(false);

    // Auto-expand root nodes
    setExpanded(new Set((json.data ?? []).map((n: OrgNode) => n.id)));
  }, []);

  useEffect(() => {
    fetchTree();
  }, [fetchTree]);

  const handleToggle = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => {
    const all = new Set<number>();
    function collect(nodes: OrgNode[]) {
      for (const n of nodes) {
        if (n.children.length > 0) all.add(n.id);
        collect(n.children);
      }
    }
    collect(tree);
    setExpanded(all);
  };

  const collapseAll = () => setExpanded(new Set());

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Admin"
        title="Organization Chart"
        description="The reporting tree with headcount and salary cost rolled up per manager — click a node to expand or collapse it."
        actions={
          <>
            <Button size="sm" onClick={expandAll}>
              Expand All
            </Button>
            <Button size="sm" onClick={collapseAll}>
              Collapse All
            </Button>
          </>
        }
      />

      <KPIGrid>
        <KPICard label="Total Headcount" value={totalHeadcount} tone="info" />
        <KPICard label="Total Monthly Salary Cost" value={formatCurrency(totalCost)} tone="success" />
      </KPIGrid>

      <SectionCard title="Reporting structure" flush>
        <div className="overflow-x-auto p-4">
          {loading ? (
            <div className="flex justify-center py-10">
              <Spinner label="Loading organization chart" />
            </div>
          ) : tree.length === 0 ? (
            <EmptyState title="No active employees found." compact />
          ) : (
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', justifyContent: 'center' }}>
              {tree.map((node) => (
                <OrgBox
                  key={node.id}
                  node={node}
                  depth={0}
                  expanded={expanded}
                  onToggle={handleToggle}
                />
              ))}
            </div>
          )}
        </div>
      </SectionCard>
    </div>
  );
}
