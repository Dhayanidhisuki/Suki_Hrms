/**
 * ESS Asset Desk: the employees on Masters > Asset Masters → Asset managers
 * (one list for every asset type) allocate, edit, return and photograph
 * assets for anyone in their company, and keep the asset types — from their
 * own ESS page (/ess/asset-desk), whatever their role. Nothing else opens
 * for them: no HR page, and only the APIs below. Shared by proxy.ts and the
 * permission helpers; the database side is assetDesk.server.ts.
 */

import { cleanPath } from './pageAccess/catalog';

export const ASSET_DESK_PATH = '/ess/asset-desk';

/**
 * The existing APIs the Asset Desk page writes through: asset types (any
 * change), an employee's assets and their photos (any change), and the
 * asset photo files (read).
 */
export function assetDeskAllowsApi(path: string, method: string): boolean {
  const p = cleanPath(path);
  if (p === '/api/masters/asset-masters' || /^\/api\/masters\/asset-masters\/\d+$/.test(p)) return true;
  if (/^\/api\/employees\/\d+\/assets(\/.+)?$/.test(p)) return true;
  return method.toUpperCase() === 'GET' && /^\/api\/uploads\/employees\/\d+\/assets\/.+$/.test(p);
}

/** The employee an allowed API path is about (assets, photo files), if any. */
export function assetDeskEmployeeId(path: string): number | null {
  const m = /^\/api\/(?:employees|uploads\/employees)\/(\d+)\//.exec(cleanPath(path));
  return m ? Number(m[1]) : null;
}
