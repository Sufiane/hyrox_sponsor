import { Readable } from 'node:stream';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvironmentVariables } from '../config/env.validation';
import type { SponsorshipProofKey } from '../common/sponsorship-proof-key';
import { S3DocumentStorage } from './s3-document-storage';

vi.mock('@aws-sdk/s3-presigned-post', () => ({ createPresignedPost: vi.fn() }));

const KEY = 'sponsorship-proofs/auction1/00000000-0000-0000-0000-000000000000.jpg' as SponsorshipProofKey;

const TARGET_KEY = 'sponsorship-proofs/auction1/11111111-1111-1111-1111-111111111111.jpg' as SponsorshipProofKey;

const settings: Record<string, string | undefined> = {
  STORAGE_ENDPOINT: 'http://localhost:9005',
  STORAGE_BUCKET: 'test-bucket',
  STORAGE_REGION: 'us-east-1',
  STORAGE_ACCESS_KEY_ID: 'key',
  STORAGE_SECRET_ACCESS_KEY: 'secret',
};

function buildStorage(send: ReturnType<typeof vi.fn>): { storage: S3DocumentStorage; client: { send: unknown } } {
  const config = { get: (name: string): string | undefined => settings[name] } as unknown as ConfigService<
    EnvironmentVariables,
    true
  >;
  const storage = new S3DocumentStorage(config);
  const client = (storage as unknown as { client: { send: unknown } }).client;

  client.send = send;

  return { storage, client };
}

describe('S3DocumentStorage', () => {
  let send: ReturnType<typeof vi.fn>;
  let storage: S3DocumentStorage;
  let client: { send: unknown };

  beforeEach(() => {
    vi.mocked(createPresignedPost).mockReset();
    send = vi.fn();
    ({ storage, client } = buildStorage(send));
  });

  describe('createUploadPost', () => {
    it('signs a post policy bound to size range and content type', async () => {
      vi.mocked(createPresignedPost).mockResolvedValue({ url: 'http://upload', fields: { key: KEY } });

      const post = await storage.createUploadPost(KEY, 'image/jpeg', 5_000_000, 900);

      expect(post).toEqual({ url: 'http://upload', fields: { key: KEY } });
      expect(createPresignedPost).toHaveBeenCalledWith(client, {
        Bucket: 'test-bucket',
        Key: KEY,
        Conditions: [
          ['content-length-range', 1, 5_000_000],
          ['eq', '$Content-Type', 'image/jpeg'],
        ],
        Fields: { 'Content-Type': 'image/jpeg', 'Content-Disposition': 'attachment' },
        Expires: 900,
      });
    });
  });

  describe('head', () => {
    describe('when the object exists', () => {
      it('returns its size', async () => {
        send.mockResolvedValue({ ContentLength: 1234 });

        await expect(storage.head(KEY)).resolves.toEqual({ sizeBytes: 1234 });
        expect(send.mock.calls[0][0].input).toEqual({ Bucket: 'test-bucket', Key: KEY });
      });
    });

    describe('when the object is missing', () => {
      it('returns null', async () => {
        send.mockRejectedValue(
          Object.assign(new Error('nf'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } }),
        );

        await expect(storage.head(KEY)).resolves.toBeNull();
      });
    });

    describe('when the error is NoSuchKey', () => {
      it('returns null', async () => {
        send.mockRejectedValue(Object.assign(new Error('nsk'), { name: 'NoSuchKey' }));

        await expect(storage.head(KEY)).resolves.toBeNull();
      });
    });

    describe('when only the http status is 404', () => {
      it('returns null', async () => {
        send.mockRejectedValue(
          Object.assign(new Error('gone'), { name: 'UnknownError', $metadata: { httpStatusCode: 404 } }),
        );

        await expect(storage.head(KEY)).resolves.toBeNull();
      });
    });

    describe('when content length is missing', () => {
      it('throws', async () => {
        send.mockResolvedValue({});

        await expect(storage.head(KEY)).rejects.toThrow('storage_content_length_missing');
      });
    });

    describe('when the sdk fails otherwise', () => {
      it('rethrows the error', async () => {
        send.mockRejectedValue(Object.assign(new Error('denied'), { name: 'AccessDenied' }));

        await expect(storage.head(KEY)).rejects.toThrow('denied');
      });
    });
  });

  describe('readRange', () => {
    it('requests the leading bytes and returns them as a buffer', async () => {
      send.mockResolvedValue({
        Body: { transformToByteArray: async (): Promise<Uint8Array> => Uint8Array.from([1, 2, 3]) },
      });

      const bytes = await storage.readRange(KEY, 16);

      expect(bytes).toEqual(Buffer.from([1, 2, 3]));
      expect(send.mock.calls[0][0].input).toEqual({ Bucket: 'test-bucket', Key: KEY, Range: 'bytes=0-15' });
    });

    describe('when length is below 1', () => {
      it('throws', async () => {
        await expect(storage.readRange(KEY, 0)).rejects.toThrow('storage_invalid_range_length');
        expect(send).not.toHaveBeenCalled();
      });
    });
  });

  describe('read', () => {
    it('returns the whole object without a range', async () => {
      send.mockResolvedValue({
        ContentLength: 3,
        Body: { transformToByteArray: async (): Promise<Uint8Array> => Uint8Array.from([1, 2, 3]) },
      });

      await expect(storage.read(KEY, 10)).resolves.toEqual(Buffer.from([1, 2, 3]));
      expect(send.mock.calls[0][0].input).toEqual({ Bucket: 'test-bucket', Key: KEY });
    });

    describe('when the object is larger than the limit', () => {
      it('rejects with storage_object_too_large', async () => {
        send.mockResolvedValue({
          ContentLength: 11,
          Body: { transformToByteArray: async (): Promise<Uint8Array> => Uint8Array.from([1]) },
        });

        await expect(storage.read(KEY, 10)).rejects.toThrow('storage_object_too_large');
      });
    });

    describe('when the body is missing', () => {
      it('rejects with storage_body_missing', async () => {
        send.mockResolvedValue({ ContentLength: 3 });

        await expect(storage.read(KEY, 10)).rejects.toThrow('storage_body_missing');
      });
    });
  });

  describe('readStream', () => {
    describe('when the body exists', () => {
      it('returns it as a stream', async () => {
        const body = Readable.from([Buffer.from([1])]);

        send.mockResolvedValue({ Body: body });

        await expect(storage.readStream(KEY)).resolves.toBe(body);
        expect(send.mock.calls[0][0].input).toEqual({ Bucket: 'test-bucket', Key: KEY });
      });
    });

    describe('when the body is missing', () => {
      it('rejects with storage_body_missing', async () => {
        send.mockResolvedValue({});

        await expect(storage.readStream(KEY)).rejects.toThrow('storage_body_missing');
      });
    });
  });

  describe('copy', () => {
    it('copies server side within the bucket', async () => {
      send.mockResolvedValue({});

      await storage.copy(KEY, TARGET_KEY);

      expect(send.mock.calls[0][0].input).toEqual({
        Bucket: 'test-bucket',
        Key: TARGET_KEY,
        CopySource: `test-bucket/${KEY}`,
      });
    });

    describe('when the sdk fails', () => {
      it('rethrows the error', async () => {
        send.mockRejectedValue(new Error('copy_failed'));

        await expect(storage.copy(KEY, TARGET_KEY)).rejects.toThrow('copy_failed');
      });
    });
  });
});
