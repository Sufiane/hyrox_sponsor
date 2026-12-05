import { checkProofMedia } from './proof-media-check.ts';

const MIB = 1_048_576;

describe('checkProofMedia', () => {
  describe('when the type is not allowed', () => {
    it('returns type_unsupported for a pdf', () => {
      expect(checkProofMedia({ type: 'application/pdf', size: 1_000 })).toBe('type_unsupported');
    });

    it('returns type_unsupported for webm video', () => {
      expect(checkProofMedia({ type: 'video/webm', size: 1_000 })).toBe('type_unsupported');
    });
  });

  describe('when the file is empty', () => {
    it('returns empty', () => {
      expect(checkProofMedia({ type: 'image/png', size: 0 })).toBe('empty');
    });
  });

  describe('when a photo is over the photo cap', () => {
    it('returns too_large for an 11 MiB jpeg', () => {
      expect(checkProofMedia({ type: 'image/jpeg', size: 11 * MIB })).toBe('too_large');
    });
  });

  describe('when the file is within its cap', () => {
    it('returns ok for a 10 MiB photo', () => {
      expect(checkProofMedia({ type: 'image/webp', size: 10 * MIB })).toBe('ok');
    });

    it('returns ok for a 100 MiB mp4', () => {
      expect(checkProofMedia({ type: 'video/mp4', size: 100 * MIB })).toBe('ok');
    });

    it('returns ok for a quicktime video', () => {
      expect(checkProofMedia({ type: 'video/quicktime', size: MIB })).toBe('ok');
    });
  });

  describe('when a video is over the video cap', () => {
    it('returns too_large', () => {
      expect(checkProofMedia({ type: 'video/mp4', size: 151 * MIB })).toBe('too_large');
    });
  });
});
