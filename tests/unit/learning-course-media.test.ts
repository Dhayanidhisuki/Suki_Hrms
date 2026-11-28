import { describe, expect, it } from 'vitest';
import { checkMedia, LIMITS } from '@/lib/learning/courseMedia';

describe('lesson file limits (decided 27 Nov)', () => {
  it('videos: MP4 / WebM up to 500 MB', () => {
    expect(checkMedia('VIDEO', 'lesson1.mp4', 400 * 1024 * 1024)).toEqual({ kind: 'VIDEO', ext: '.mp4' });
    expect(checkMedia('VIDEO', 'lesson1.WEBM', 10)).toEqual({ kind: 'VIDEO', ext: '.webm' });
    expect(checkMedia('VIDEO', 'lesson1.mov', 10)).toMatchObject({ error: expect.stringMatching(/MP4 or WebM/) });
    expect(checkMedia('VIDEO', 'big.mp4', LIMITS.VIDEO.bytes + 1)).toMatchObject({ error: expect.stringMatching(/500 MB/) });
  });
  it('documents: PDF, PowerPoint, Word up to 50 MB', () => {
    expect(checkMedia('DOCUMENT', 'deck.pptx', 1000)).toEqual({ kind: 'DOCUMENT', ext: '.pptx' });
    expect(checkMedia('DOCUMENT', 'sheet.xlsx', 1000)).toMatchObject({ error: expect.any(String) });
    expect(checkMedia('DOCUMENT', 'doc.pdf', 0)).toMatchObject({ error: 'The file is empty' });
  });
  it('only video or document lessons take files', () => {
    expect(checkMedia('TEXT', 'a.pdf', 10)).toMatchObject({ error: expect.any(String) });
  });
});
