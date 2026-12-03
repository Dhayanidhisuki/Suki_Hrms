/**
 * Masters > Asset Masters: device types and the standard details an asset
 * type carries (make, model, RAM, ROM, OS, default value). Picking the type
 * on an employee's Assets tab fills those fields there (assetMasterPrefill),
 * and each unit can still be edited. No server-only imports here.
 */

export const DEVICE_TYPES = [
  'Laptop',
  'Desktop',
  'Mobile',
  'Tablet',
  'Monitor',
  'Accessory',
  'Printer',
  'Network Device',
  'SIM Card',
  'ID Card',
  'Vehicle',
  'Uniform',
  'Safety Item',
  'Furniture',
  'Tools',
  'Other',
] as const;

/** The asset-type details shared with the employee's Assets tab. */
export const ASSET_SPEC_FIELDS = ['make', 'model', 'ram', 'rom', 'os'] as const;

export interface AssetMasterSpecs {
  id: number;
  make?: string | null;
  model?: string | null;
  ram?: string | null;
  rom?: string | null;
  os?: string | null;
  /** Decimal — arrives from the API as a string. */
  defaultValue?: string | number | null;
}

/**
 * Values to fill on the Allocate / Edit Asset form when an asset type is
 * picked: each detail the type has replaces the form's value; details the
 * type leaves blank keep whatever the form already holds.
 */
export function assetMasterPrefill(
  masters: readonly AssetMasterSpecs[],
  assetMasterId: unknown
): Record<string, string | number> {
  const m = masters.find((x) => x.id === Number(assetMasterId));
  if (!m) return {};
  const out: Record<string, string | number> = {};
  for (const f of ASSET_SPEC_FIELDS) {
    const v = m[f];
    if (typeof v === 'string' && v.trim()) out[f] = v;
  }
  if (m.defaultValue !== null && m.defaultValue !== undefined && m.defaultValue !== '') {
    out.assetValue = Number(m.defaultValue);
  }
  return out;
}
