import { Injectable, Logger } from '@nestjs/common';
import sharp, { type Metadata } from 'sharp';
import { InvalidValueError } from '../common/domain-error';
import {
  IMAGE_JPEG_QUALITY,
  IMAGE_MAX_OUTPUT_SIDE_PX,
  IMAGE_MAX_PIXELS,
  IMAGE_MIN_SIDE_PX,
  IMAGE_WEBP_QUALITY,
} from '../common/proof-media-limits';
import { ImageSanitizer, type SanitizedImage } from './image-sanitizer';

const DECODE_OPTIONS = { limitInputPixels: IMAGE_MAX_PIXELS, failOn: 'error' } as const;

@Injectable()
export class SharpImageSanitizer extends ImageSanitizer {
  private readonly logger = new Logger(SharpImageSanitizer.name);

  constructor() {
    super();
    sharp.cache(false);
  }

  async sanitize(body: Buffer): Promise<SanitizedImage> {
    const metadata = await this.readMetadata(body);
    const { width, height, format } = metadata;

    if (width == null || height == null || (format !== 'jpeg' && format !== 'png' && format !== 'webp')) {
      this.logger.warn(`Unsupported image format ${String(format)}`);

      throw new InvalidValueError('image_decode_failed');
    }

    if (width * height > IMAGE_MAX_PIXELS) {
      this.logger.warn(`Image of ${width}x${height} exceeds the pixel limit`);

      throw new InvalidValueError('image_too_many_pixels');
    }

    if (Math.min(width, height) < IMAGE_MIN_SIDE_PX) {
      this.logger.warn(`Image of ${width}x${height} is below the minimum side`);

      throw new InvalidValueError('image_too_small');
    }

    return this.reencode(body, format);
  }

  private async readMetadata(body: Buffer): Promise<Metadata> {
    try {
      return await sharp(body, { failOn: 'error' }).metadata();
    } catch (error) {
      this.logger.warn(`Image metadata read failed: ${String(error)}`);

      throw new InvalidValueError('image_decode_failed');
    }
  }

  private async reencode(body: Buffer, format: 'jpeg' | 'png' | 'webp'): Promise<SanitizedImage> {
    const pipeline = sharp(body, { ...DECODE_OPTIONS, animated: false })
      .rotate()
      .resize({
        width: IMAGE_MAX_OUTPUT_SIDE_PX,
        height: IMAGE_MAX_OUTPUT_SIDE_PX,
        fit: 'inside',
        withoutEnlargement: true,
      });

    try {
      if (format === 'jpeg') {
        const { data, info } = await pipeline
          .jpeg({ quality: IMAGE_JPEG_QUALITY })
          .toBuffer({ resolveWithObject: true });

        return { body: data, extension: 'jpg', contentType: 'image/jpeg', width: info.width, height: info.height };
      }

      if (format === 'webp') {
        const { data, info } = await pipeline
          .webp({ quality: IMAGE_WEBP_QUALITY })
          .toBuffer({ resolveWithObject: true });

        return { body: data, extension: 'webp', contentType: 'image/webp', width: info.width, height: info.height };
      }

      const { data, info } = await pipeline.png().toBuffer({ resolveWithObject: true });

      return { body: data, extension: 'png', contentType: 'image/png', width: info.width, height: info.height };
    } catch (error) {
      this.logger.warn(`Image re-encode failed: ${String(error)}`);

      throw new InvalidValueError('image_decode_failed');
    }
  }
}
