/**
 * The colour a category value (department, designation, type…) gets as a
 * screen chip — see TableCells.tsx's <ValueChip>. Pulled out so a report's
 * Excel export (lib/reportXlsx.ts) can colour the same cells the same way,
 * without the export module importing a 'use client' component file.
 */

const PALETTE = ['#5b6cd9', '#d9733f', '#2b9fd6', '#c99a12', '#a24fc2', '#1f9e74', '#d1477a', '#3f8f9e'];

function hashIndex(value: string, size: number) {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) >>> 0;
  return h % size;
}

export function chipColor(value: string) {
  return PALETTE[hashIndex(value.trim().toUpperCase(), PALETTE.length)];
}
