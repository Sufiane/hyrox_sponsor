import { detectDocumentType } from './document-sniffer';
import type { ProofMediaExtension } from './sponsorship-proof-key';

export type DetectedProofMedia = {
  kind: 'PHOTO' | 'VIDEO';
  extension: ProofMediaExtension;
  contentType: string;
};

const FTYP_HEADER_LENGTH = 12;
const MP4_BRANDS = new Set(['isom', 'iso2', 'mp41', 'mp42', 'avc1']);
const MOV_BRAND = 'qt  ';

function detectVideo(buffer: Buffer): DetectedProofMedia | null {
  if (buffer.length < FTYP_HEADER_LENGTH || buffer.subarray(4, 8).toString('ascii') !== 'ftyp') {
    return null;
  }

  const brand = buffer.subarray(8, 12).toString('ascii');

  if (MP4_BRANDS.has(brand)) {
    return { kind: 'VIDEO', extension: 'mp4', contentType: 'video/mp4' };
  }

  if (brand === MOV_BRAND) {
    return { kind: 'VIDEO', extension: 'mov', contentType: 'video/quicktime' };
  }

  return null;
}

export function detectProofMedia(buffer: Buffer): DetectedProofMedia | null {
  const document = detectDocumentType(buffer);

  if (document !== null && document.extension !== 'pdf') {
    return { kind: 'PHOTO', extension: document.extension, contentType: document.contentType };
  }

  return detectVideo(buffer);
}
