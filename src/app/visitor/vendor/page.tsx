'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Button, EmptyState, PageHeader, SectionCard, Spinner, useToast } from '@/components/ui';
import { fetchVisitorOptions, type VisitorOptions } from '@/lib/visitor-form-fields';

const CATEGORIES: { key: keyof VisitorOptions; label: string }[] = [
  { key: 'visitor_type', label: 'Visitor Type' },
  { key: 'visitor_purpose', label: 'Purpose' },
];

export default function VendorPage() {
  const router = useRouter();
  const toast = useToast();
  const [options, setOptions] = useState<VisitorOptions>({
    visitor_type: [],
    visitor_purpose: [],
    visitor_food_category: [],
    visitor_food_type: [],
    visitor_gadgets: [],
  });
  const [loading, setLoading] = useState(true);
  const [newLabel, setNewLabel] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        setAllowed(data?.roleCode === 'company-admin' || data?.isSuperAdmin);
      })
      .catch(() => setAllowed(false));
  }, []);

  useEffect(() => {
    if (allowed === false) router.replace('/visitor/gate-inward');
  }, [allowed, router]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setOptions(await fetchVisitorOptions());
    } catch {
      toast.error('Failed to load options');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { if (allowed) load(); }, [allowed, load]);

  const addOption = async (category: string) => {
    const label = newLabel[category]?.trim();
    if (!label) return;
    setAdding(category);
    try {
      const res = await fetch('/api/visitor/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, label }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Save failed');
      }
      setNewLabel((p) => ({ ...p, [category]: '' }));
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setAdding(null);
    }
  };

  if (allowed === null || !allowed) {
    return (
      <div className="flex justify-center p-8"><Spinner /></div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Visitor"
        title="Vendor"
        description="Manage Visitor Type and Purpose options"
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {CATEGORIES.map((cat) => (
          <SectionCard key={cat.key} title={cat.label}>
            <div className="flex gap-2">
              <input
                type="text"
                value={newLabel[cat.key] ?? ''}
                onChange={(e) => setNewLabel((p) => ({ ...p, [cat.key]: e.target.value }))}
                placeholder={`New ${cat.label.toLowerCase()}...`}
                className="form-control flex-1"
              />
              <Button
                variant="primary"
                onClick={() => addOption(cat.key)}
                loading={adding === cat.key}
                disabled={adding === cat.key || !newLabel[cat.key]?.trim()}
              >
                Add
              </Button>
            </div>

            <div className="mt-4 space-y-1">
              {loading ? (
                <div className="flex justify-center py-3"><Spinner /></div>
              ) : options[cat.key].length === 0 ? (
                <EmptyState title="No entries yet." compact />
              ) : (
                options[cat.key].map((opt) => (
                  <div key={opt.value} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                    <span>{opt.label}</span>
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{opt.value}</span>
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        ))}
      </div>
    </div>
  );
}
