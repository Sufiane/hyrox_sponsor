import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from './entry-types.ts';

export function checkDocument(file: File): string | null {
  if (file.size === 0) {
    return 'document_missing';
  }

  if (file.size > MAX_DOCUMENT_BYTES) {
    return 'document_too_large';
  }

  return (DOCUMENT_TYPES as readonly string[]).includes(file.type) ? null : 'document_type_unsupported';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1_024) {
    return `${bytes} B`;
  }

  if (bytes < 1_048_576) {
    return `${Math.round(bytes / 1_024)} KB`;
  }

  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}
