import { detectProofMedia } from './proof-media-sniffer';

function ftyp(brand: string): Buffer {
  return Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftyp'), Buffer.from(brand), Buffer.alloc(16)]);
}

describe('detectProofMedia', () => {
  describe('when the buffer is an ISO BMFF file with an mp4 brand', () => {
    it.each(['isom', 'mp42', 'mp41', 'iso2', 'avc1'])('detects mp4 for brand %s', (brand) => {
      expect(detectProofMedia(ftyp(brand))).toEqual({ kind: 'VIDEO', extension: 'mp4', contentType: 'video/mp4' });
    });
  });

  describe('when the brand is qt', () => {
    it('detects mov', () => {
      expect(detectProofMedia(ftyp('qt  '))).toEqual({
        kind: 'VIDEO',
        extension: 'mov',
        contentType: 'video/quicktime',
      });
    });
  });

  describe('when the brand is unknown', () => {
    it('returns null', () => {
      expect(detectProofMedia(ftyp('heic'))).toBeNull();
    });
  });

  describe('when the buffer is a jpeg', () => {
    it('detects a photo', () => {
      expect(detectProofMedia(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toEqual({
        kind: 'PHOTO',
        extension: 'jpg',
        contentType: 'image/jpeg',
      });
    });
  });

  describe('when the buffer is a pdf', () => {
    it('returns null', () => {
      expect(detectProofMedia(Buffer.from('%PDF-1.7'))).toBeNull();
    });
  });

  describe('when the buffer is shorter than a ftyp header', () => {
    it('returns null', () => {
      expect(detectProofMedia(Buffer.from('ftyp'))).toBeNull();
    });
  });
});
