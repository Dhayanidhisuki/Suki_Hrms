import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadFile } from '@/lib/downloadUrl';

function mockFetch(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })));
}

describe('downloadFile', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('turns a 403 into a readable access message instead of raw JSON', async () => {
    mockFetch(403, { error: 'Forbidden — insufficient permissions', required: 'platform.document.view' });
    await expect(downloadFile('/api/platform/document/1/download')).rejects.toThrow(/do not have access/i);
  });

  it('surfaces the server error message for other failures', async () => {
    mockFetch(404, { error: 'File not found' });
    await expect(downloadFile('/api/platform/document/1/download')).rejects.toThrow('File not found');
  });

  it('falls back to the status code when the body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('boom', { status: 500 })));
    await expect(downloadFile('/x')).rejects.toThrow('Download failed (500)');
  });
});
