import * as shared from '@hyrox-sponsor/shared/proof-media';
import * as backend from './proof-media-limits';

describe('proof media limits contract', () => {
  describe('when compared with the backend constants', () => {
    it('has the same photo cap', () => {
      expect(shared.PROOF_PHOTO_MAX_BYTES).toBe(backend.PROOF_PHOTO_MAX_BYTES);
    });

    it('has the same video cap', () => {
      expect(shared.PROOF_VIDEO_MAX_BYTES).toBe(backend.PROOF_VIDEO_MAX_BYTES);
    });
  });
});

describe('image limits', () => {
  it('pins the sanitiser limits', () => {
    expect([
      backend.IMAGE_MAX_PIXELS,
      backend.IMAGE_MIN_SIDE_PX,
      backend.IMAGE_MAX_OUTPUT_SIDE_PX,
      backend.IMAGE_JPEG_QUALITY,
      backend.IMAGE_WEBP_QUALITY,
    ]).toEqual([50_000_000, 200, 4_096, 85, 85]);
  });
});
