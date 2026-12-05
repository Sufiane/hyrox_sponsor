import {
  PROOF_PHOTO_CONTENT_TYPES,
  PROOF_PHOTO_MAX_BYTES,
  PROOF_VIDEO_CONTENT_TYPES,
  PROOF_VIDEO_MAX_BYTES,
} from '@hyrox-sponsor/shared/proof-media';

export type ProofMediaCheck = 'ok' | 'type_unsupported' | 'too_large' | 'empty';

export const PROOF_ACCEPT = [...PROOF_PHOTO_CONTENT_TYPES, ...PROOF_VIDEO_CONTENT_TYPES].join(',');

export function checkProofMedia(file: { type: string; size: number }): ProofMediaCheck {
  const isPhoto = (PROOF_PHOTO_CONTENT_TYPES as readonly string[]).includes(file.type);
  const isVideo = (PROOF_VIDEO_CONTENT_TYPES as readonly string[]).includes(file.type);

  if (!isPhoto && !isVideo) {
    return 'type_unsupported';
  }

  if (file.size === 0) {
    return 'empty';
  }

  if (file.size > (isPhoto ? PROOF_PHOTO_MAX_BYTES : PROOF_VIDEO_MAX_BYTES)) {
    return 'too_large';
  }

  return 'ok';
}
