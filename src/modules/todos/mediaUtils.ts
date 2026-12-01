import type React from 'react';
import type { TodoAttachment } from '../../types/todo';

export const MAX_TODO_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const MAX_TODO_FILE_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export const ALLOWED_TODO_DOCUMENT_MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  log: 'text/plain',
  yaml: 'text/yaml',
  yml: 'text/yaml',
  zip: 'application/zip',
  '7z': 'application/x-7z-compressed'
};

export const TODO_DOCUMENT_FILE_ACCEPT =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.markdown,.csv,.json,.log,.yaml,.yml,.zip,.7z';

const SUPPORTED_RASTER_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/bmp',
  'image/gif'
]);

export function isImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/svg+xml' || /\.svg$/i.test(file.name)) return false;
  if (SUPPORTED_RASTER_MIME_TYPES.has(mime)) return true;
  return /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name);
}

export function extractFileExtension(fileName: string): string {
  const match = fileName.trim().match(/\.([a-zA-Z0-9]+)$/);
  return match ? match[1].toLowerCase() : '';
}

export function resolveDocumentMimeType(fileName: string): string | null {
  const ext = extractFileExtension(fileName);
  return ALLOWED_TODO_DOCUMENT_MIME_BY_EXT[ext] || null;
}

export function isAllowedDocumentFile(file: { name: string }): boolean {
  return Boolean(resolveDocumentMimeType(file.name));
}

export function isAttachmentFileOversized(file: File): boolean {
  return file.size > MAX_TODO_ATTACHMENT_BYTES;
}

export function isDocumentFileOversized(file: File): boolean {
  return file.size > MAX_TODO_FILE_ATTACHMENT_BYTES;
}

export function getFileExtensionBadgeMeta(fileName: string): {
  label: string;
  badgeClass: string;
} {
  const ext = extractFileExtension(fileName);
  if (ext === 'pdf') {
    return { label: 'PDF', badgeClass: 'border-rose-200 bg-rose-50 text-rose-700' };
  }
  if (ext === 'doc' || ext === 'docx') {
    return { label: 'WORD', badgeClass: 'border-sky-200 bg-sky-50 text-sky-700' };
  }
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') {
    return { label: ext.toUpperCase(), badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
  }
  if (ext === 'ppt' || ext === 'pptx') {
    return { label: 'PPT', badgeClass: 'border-amber-200 bg-amber-50 text-amber-700' };
  }
  if (ext === 'zip' || ext === '7z') {
    return { label: ext.toUpperCase(), badgeClass: 'border-violet-200 bg-violet-50 text-violet-700' };
  }
  if (ext === 'md' || ext === 'markdown' || ext === 'txt' || ext === 'log' || ext === 'json' || ext === 'yaml' || ext === 'yml') {
    return { label: ext.toUpperCase(), badgeClass: 'border-slate-200 bg-slate-100 text-slate-700' };
  }
  return {
    label: ext ? ext.slice(0, 4).toUpperCase() : 'FILE',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600'
  };
}

export function formatBytes(sizeBytes?: number): string {
  if (!sizeBytes || sizeBytes <= 0) return '0 B';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isAttachmentContainMode(att: TodoAttachment): boolean {
  return att.previewMode === 'contain';
}

export function attachmentImageStyle(att: TodoAttachment): React.CSSProperties {
  if (isAttachmentContainMode(att)) {
    return {};
  }
  const fx = typeof att.focalPoint?.x === 'number' ? att.focalPoint.x : 0.5;
  const fy =
    typeof att.focalPoint?.y === 'number'
      ? att.focalPoint.y
      : att.orientation === 'portrait'
        ? 0.36
        : 0.5;
  return {
    objectPosition: `${Math.round(fx * 100)}% ${Math.round(fy * 100)}%`
  };
}

export function formatOrientationLabel(att: TodoAttachment): string {
  if (att.orientation === 'portrait') return '竖图';
  if (att.orientation === 'square') return '方图';
  if (att.orientation === 'landscape') return '横图';
  if (att.height > att.width) return '竖图';
  if (att.width === att.height && att.width > 0) return '方图';
  return '横图';
}
