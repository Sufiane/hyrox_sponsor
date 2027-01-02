import type { Readable } from 'node:stream';
import type { DocumentKey } from '../common/document-key';
import type { ResultProofKey } from '../common/result-proof-key';
import type { SponsorshipProofKey } from '../common/sponsorship-proof-key';

export type StorageKey = DocumentKey | ResultProofKey | SponsorshipProofKey;

export type UploadPost = { url: string; fields: Record<string, string> };

export abstract class DocumentStorage {
  abstract put(key: StorageKey, body: Buffer, contentType: string): Promise<void>;
  abstract delete(key: StorageKey): Promise<void>;
  abstract copy(from: StorageKey, to: StorageKey): Promise<void>;
  abstract signedGetUrl(key: StorageKey, expiresInSeconds: number): Promise<string>;
  abstract createUploadPost(
    key: StorageKey,
    contentType: string,
    maxBytes: number,
    expiresInSeconds: number,
  ): Promise<UploadPost>;
  abstract head(key: StorageKey): Promise<{ sizeBytes: number } | null>;
  abstract readRange(key: StorageKey, length: number): Promise<Buffer>;
  abstract read(key: StorageKey, maxBytes: number): Promise<Buffer>;
  abstract readStream(key: StorageKey): Promise<Readable>;
}
