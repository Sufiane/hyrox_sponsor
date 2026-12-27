import { checkDocument } from './document-check.ts';

function fileOf(type: string, size: number, name = 'bib'): File {
  const file = new File(['x'], name, { type });

  Object.defineProperty(file, 'size', { value: size });

  return file;
}

describe('checkDocument', () => {
  describe('when the file is a supported type within the limit', () => {
    it.each(['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])('accepts %s', (type) => {
      expect(checkDocument(fileOf(type, 1_000))).toBeNull();
    });

    it('accepts a file of exactly 10 MiB', () => {
      expect(checkDocument(fileOf('image/png', 10_485_760))).toBeNull();
    });
  });

  describe('when the file is empty', () => {
    it('returns document_missing', () => {
      expect(checkDocument(fileOf('image/png', 0))).toBe('document_missing');
    });
  });

  describe('when the file is over 10 MiB', () => {
    it('returns document_too_large', () => {
      expect(checkDocument(fileOf('image/png', 10_485_761))).toBe('document_too_large');
    });
  });

  describe('when the type is not supported', () => {
    it('returns document_type_unsupported', () => {
      expect(checkDocument(fileOf('image/gif', 1_000))).toBe('document_type_unsupported');
    });
  });
});
