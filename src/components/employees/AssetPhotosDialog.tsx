/**
 * Employee profile > Assets: optional photos of one allocated asset — its
 * condition when new, or a crack / damage found later. Thumbnails open full
 * size; HR can add (several at once, with an optional note) and delete.
 * On a phone the picker also offers the camera.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Button, ConfirmDialog, FilePreviewModal, OverlayModal, Spinner, useToast } from '@/components/ui';
import {
  ASSET_PHOTO_ACCEPT,
  ASSET_PHOTO_EXTENSIONS,
  ASSET_PHOTO_MAX_BYTES,
  ASSET_PHOTO_MAX_PER_ASSET,
  ASSET_PHOTO_NOTE_MAX,
  type AssetPhotoDto,
} from '@/lib/assetPhotos';

interface AssetPhotosDialogProps {
  employeeId: number | string;
  /** The allocation whose photos are shown; null = closed. */
  asset: { id: number; label: string } | null;
  readOnly: boolean;
  onClose: () => void;
  /** After an add / delete, so the Assets table can refresh its photo count. */
  onChanged: () => void;
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

/**
 * Render with `key={asset?.id}` so each asset opens with fresh state.
 */
export default function AssetPhotosDialog({ employeeId, asset, readOnly, onClose, onChanged }: AssetPhotosDialogProps) {
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<AssetPhotoDto[]>([]);
  const [loading, setLoading] = useState(asset !== null);
  const [reloadKey, setReloadKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState('');
  const [viewing, setViewing] = useState<AssetPhotoDto | null>(null);
  const [deleting, setDeleting] = useState<AssetPhotoDto | null>(null);

  const baseUrl = asset ? `/api/employees/${employeeId}/assets/${asset.id}/photos` : null;

  useEffect(() => {
    if (!baseUrl) return;
    let alive = true;
    fetch(baseUrl)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error ?? 'Could not load photos');
        if (alive) setPhotos(json.data ?? []);
      })
      .catch((err) => alive && toast.error(err instanceof Error ? err.message : 'Could not load photos'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [baseUrl, reloadKey, toast]);

  /** After an add / delete: refetch here and let the Assets table refresh its count. */
  const changed = useCallback(() => {
    setReloadKey((k) => k + 1);
    onChanged();
  }, [onChanged]);

  const upload = async (list: FileList | null) => {
    if (!baseUrl || !list || list.length === 0) return;
    const files = Array.from(list);
    if (fileInput.current) fileInput.current.value = '';

    const notPhoto = files.find((f) => !ASSET_PHOTO_EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext)));
    if (notPhoto) return toast.error(`"${notPhoto.name}" is not a photo — only JPG, PNG or WEBP`);
    const tooBig = files.find((f) => f.size > ASSET_PHOTO_MAX_BYTES);
    if (tooBig) return toast.error(`"${tooBig.name}" is too large — maximum 10 MB per photo`);
    if (photos.length + files.length > ASSET_PHOTO_MAX_PER_ASSET) {
      return toast.error(`An asset can have at most ${ASSET_PHOTO_MAX_PER_ASSET} photos — ${photos.length} already added`);
    }

    const body = new FormData();
    files.forEach((f) => body.append('file', f));
    if (note.trim()) body.append('note', note.trim());

    setUploading(true);
    try {
      const res = await fetch(baseUrl, { method: 'POST', body });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Upload failed');
      toast.success(files.length === 1 ? 'Photo added' : `${files.length} photos added`);
      setNote('');
      changed();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const remove = async (photo: AssetPhotoDto) => {
    if (!baseUrl) return;
    const res = await fetch(`${baseUrl}/${photo.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      toast.error(json.error ?? 'Delete failed');
      return;
    }
    toast.success('Photo deleted');
    changed();
  };

  return (
    <>
      <OverlayModal
        open={asset !== null}
        onClose={onClose}
        title={`Photos — ${asset?.label ?? ''}`}
        subtitle="Optional. Record the asset's condition — new, cracks or any damage."
        size="lg"
        footer={
          <div className="flex justify-end">
            <Button variant="secondary" onClick={onClose}>Close</Button>
          </div>
        }
      >
        <div className="space-y-4">
          {!readOnly && (
            <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
              <label className="min-w-[220px] flex-1 text-sm">
                <span className="mb-1 block font-medium" style={{ color: 'var(--text-secondary)' }}>Note (optional)</span>
                <input
                  type="text"
                  value={note}
                  maxLength={ASSET_PHOTO_NOTE_MAX}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. New / Crack on screen / Dent on lid"
                  className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                  style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}
                />
              </label>
              <input
                ref={fileInput}
                type="file"
                accept={ASSET_PHOTO_ACCEPT}
                multiple
                className="hidden"
                onChange={(e) => upload(e.target.files)}
              />
              <Button
                variant="primary"
                leftIcon={<ImagePlus size={16} />}
                loading={uploading}
                disabled={photos.length >= ASSET_PHOTO_MAX_PER_ASSET}
                onClick={() => fileInput.current?.click()}
              >
                Add photos
              </Button>
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-10"><Spinner /></div>
          ) : photos.length === 0 ? (
            <p className="py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              No photos yet.{readOnly ? '' : ' Photos are optional — add them to show the asset is new, or to record cracks or damage.'}
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {photos.map((p) => (
                <li key={p.id} className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
                  <button
                    type="button"
                    onClick={() => setViewing(p)}
                    className="block aspect-[4/3] w-full cursor-zoom-in"
                    style={{ background: 'var(--bg-subtle)' }}
                    aria-label={`Open ${p.fileName}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- permission-gated /api/uploads file */}
                    <img src={p.url} alt={p.note ?? p.fileName} loading="lazy" className="h-full w-full object-cover" />
                  </button>
                  <div className="flex items-start gap-2 px-2.5 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium" style={{ color: 'var(--text-primary)' }} title={p.note ?? undefined}>
                        {p.note || 'No note'}
                      </p>
                      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{fmtDate(p.createdAt)}</p>
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => setDeleting(p)}
                        className="rounded p-1 hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--color-danger)' }}
                        aria-label={`Delete ${p.fileName}`}
                        title="Delete photo"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {photos.length > 0 && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {photos.length} of {ASSET_PHOTO_MAX_PER_ASSET} photos · JPG, PNG or WEBP, up to 10 MB each
            </p>
          )}
        </div>
      </OverlayModal>

      {viewing && (
        <FilePreviewModal
          open
          onClose={() => setViewing(null)}
          title={viewing.note || viewing.fileName}
          source={viewing.url}
          fileName={viewing.fileName}
        />
      )}

      <ConfirmDialog
        title="Delete this photo?"
        message={deleting?.note ? `"${deleting.note}" — this cannot be undone.` : 'This cannot be undone.'}
        isOpen={deleting !== null}
        onConfirm={() => deleting && remove(deleting)}
        onClose={() => setDeleting(null)}
        layer="nested"
      />
    </>
  );
}
