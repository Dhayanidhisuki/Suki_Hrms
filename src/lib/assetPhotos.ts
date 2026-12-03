/**
 * Employee > Assets: optional photos per allocated asset (its condition when
 * new, or a crack / damage found later). Shared by the API routes under
 * /api/employees/[id]/assets/[recordId]/photos and the Photos dialog — no
 * server-only imports here.
 */

export const ASSET_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;
/** `accept` for the file picker — on a phone it also offers the camera. */
export const ASSET_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';
export const ASSET_PHOTO_MAX_BYTES = 10 * 1024 * 1024; // 10 MB per photo
export const ASSET_PHOTO_MAX_PER_ASSET = 20;
export const ASSET_PHOTO_NOTE_MAX = 200;

/** Folder under uploads/ — served by /api/uploads with the employee's company check. */
export function assetPhotoFolder(employeeId: number, allocationId: number): string {
  return `employees/${employeeId}/assets/${allocationId}`;
}

export interface AssetPhotoDto {
  id: number;
  url: string;
  fileName: string;
  fileSizeBytes: number;
  note: string | null;
  createdAt: string;
}

export function toAssetPhotoDto(p: {
  id: number;
  storageKey: string;
  originalFileName: string;
  fileSizeBytes: number;
  note: string | null;
  createdAt: Date;
}): AssetPhotoDto {
  return {
    id: p.id,
    url: `/api/uploads/${p.storageKey}`,
    fileName: p.originalFileName,
    fileSizeBytes: p.fileSizeBytes,
    note: p.note,
    createdAt: p.createdAt.toISOString(),
  };
}
