'use client';

import Icon from '@/components/layout/NavIcons';

/**
 * Drop-zone style file input: a Choose button, the selected file's name,
 * and a hint line. The same treatment JD Master's upload flows use.
 */
export default function FilePicker({
  accept,
  fileName,
  hint,
  onChange,
}: {
  accept: string;
  fileName?: string | null;
  hint: string;
  onChange: (file: File | null) => void;
}) {
  return (
    <label
      className="relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition hover:opacity-90"
      style={{ borderColor: 'var(--primary)', backgroundColor: 'var(--primary-light)' }}
    >
      <span
        className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold shadow-sm"
        style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }}
      >
        <Icon name="upload" size={14} />
        Choose file
      </span>
      <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
        {fileName || 'No file selected'}
      </span>
      <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
        {hint}
      </span>
      <input
        type="file"
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        accept={accept}
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
      />
    </label>
  );
}
