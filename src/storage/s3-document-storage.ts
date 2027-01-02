import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Readable } from 'node:stream';
import type { EnvironmentVariables } from '../config/env.validation';
import { DocumentStorage, type StorageKey, type UploadPost } from './document-storage';

function isNotFound(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;

  return error.name === 'NotFound' || error.name === 'NoSuchKey' || status === 404;
}

@Injectable()
export class S3DocumentStorage implements DocumentStorage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    const endpoint = config.get('STORAGE_ENDPOINT', { infer: true });

    this.bucket = config.get('STORAGE_BUCKET', { infer: true });
    this.client = new S3Client({
      region: config.get('STORAGE_REGION', { infer: true }),
      endpoint,
      forcePathStyle: endpoint != null,
      credentials: {
        accessKeyId: config.get('STORAGE_ACCESS_KEY_ID', { infer: true }),
        secretAccessKey: config.get('STORAGE_SECRET_ACCESS_KEY', { infer: true }),
      },
    });
  }

  async put(key: StorageKey, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ContentDisposition: 'attachment',
      }),
    );
  }

  async delete(key: StorageKey): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async copy(from: StorageKey, to: StorageKey): Promise<void> {
    await this.client.send(
      new CopyObjectCommand({ Bucket: this.bucket, Key: to, CopySource: `${this.bucket}/${from}` }),
    );
  }

  signedGetUrl(key: StorageKey, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: expiresInSeconds,
    });
  }

  async createUploadPost(
    key: StorageKey,
    contentType: string,
    maxBytes: number,
    expiresInSeconds: number,
  ): Promise<UploadPost> {
    const post = await createPresignedPost(this.client, {
      Bucket: this.bucket,
      Key: key,
      Conditions: [
        ['content-length-range', 1, maxBytes],
        ['eq', '$Content-Type', contentType],
      ],
      Fields: { 'Content-Type': contentType, 'Content-Disposition': 'attachment' },
      Expires: expiresInSeconds,
    });

    return { url: post.url, fields: post.fields };
  }

  async head(key: StorageKey): Promise<{ sizeBytes: number } | null> {
    try {
      const output = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));

      if (output.ContentLength == null) {
        throw new Error('storage_content_length_missing');
      }

      return { sizeBytes: output.ContentLength };
    } catch (error) {
      if (isNotFound(error)) {
        return null;
      }

      throw error;
    }
  }

  async readRange(key: StorageKey, length: number): Promise<Buffer> {
    if (length < 1) {
      throw new Error('storage_invalid_range_length');
    }

    const output = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${length - 1}` }),
    );
    const bytes = await output.Body?.transformToByteArray();

    return Buffer.from(bytes ?? []);
  }

  async read(key: StorageKey, maxBytes: number): Promise<Buffer> {
    const output = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));

    if (output.ContentLength != null && output.ContentLength > maxBytes) {
      throw new Error('storage_object_too_large');
    }

    if (output.Body == null) {
      throw new Error('storage_body_missing');
    }

    return Buffer.from(await output.Body.transformToByteArray());
  }

  async readStream(key: StorageKey): Promise<Readable> {
    const output = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));

    if (output.Body == null) {
      throw new Error('storage_body_missing');
    }

    return output.Body as Readable;
  }
}
