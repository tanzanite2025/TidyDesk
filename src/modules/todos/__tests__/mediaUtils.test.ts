import { describe, expect, it } from 'vitest';
import {
  getFileExtensionBadgeMeta,
  isAllowedDocumentFile,
  isDocumentFileOversized,
  isImageFile,
  MAX_TODO_FILE_ATTACHMENT_BYTES,
  resolveDocumentMimeType
} from '../mediaUtils';

describe('todo media and generic document file helpers', () => {
  it('recognizes safe office, markdown, text, and archive files while blocking scripts', () => {
    expect(isAllowedDocumentFile({ name: '需求评审.pdf' })).toBe(true);
    expect(isAllowedDocumentFile({ name: '排期表.xlsx' })).toBe(true);
    expect(isAllowedDocumentFile({ name: '会议纪要.DOCX' })).toBe(true);
    expect(isAllowedDocumentFile({ name: 'release.zip' })).toBe(true);
    expect(resolveDocumentMimeType('README.md')).toBe('text/markdown');
    expect(resolveDocumentMimeType('script.html')).toBeNull();
    expect(isAllowedDocumentFile({ name: 'malware.exe' })).toBe(false);
    expect(isAllowedDocumentFile({ name: 'vector.svg' })).toBe(false);
  });

  it('rejects svg as raster images and formats document extension badges', () => {
    expect(isImageFile(new File(['x'], 'diagram.svg', { type: 'image/svg+xml' }))).toBe(false);
    expect(isImageFile(new File(['x'], 'photo.webp', { type: 'image/webp' }))).toBe(true);

    expect(getFileExtensionBadgeMeta('report.pdf').label).toBe('PDF');
    expect(getFileExtensionBadgeMeta('spec.docx').label).toBe('WORD');
    expect(getFileExtensionBadgeMeta('budget.xlsx').label).toBe('XLSX');
    expect(getFileExtensionBadgeMeta('bundle.7z').label).toBe('7Z');

    expect(
      isDocumentFileOversized({ size: MAX_TODO_FILE_ATTACHMENT_BYTES + 1 } as File)
    ).toBe(true);
  });
});
