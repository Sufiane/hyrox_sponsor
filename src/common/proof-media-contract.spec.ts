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
