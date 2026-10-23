import { describe, expect, it } from 'vitest';
import { mimeForFileName, previewKind } from './file-types';

describe('file types', () => {
  it('previews PDFs, images and text; Word / Excel are download-only', () => {
    expect(previewKind('Offer-HRM-OFL-2026-0001.pdf')).toBe('pdf');
    expect(previewKind('1000505058 (1).JPG')).toBe('image');
    expect(previewKind('notes.txt')).toBe('text');
    expect(previewKind('KUN HRMS Recruitment - BRD.docx')).toBeNull();
    expect(previewKind(null)).toBeNull();
  });
  it('gives the right Content-Type', () => {
    expect(mimeForFileName('a.pdf')).toBe('application/pdf');
    expect(mimeForFileName('a.png')).toBe('image/png');
    expect(mimeForFileName('a.exe')).toBe('application/octet-stream');
  });
});
