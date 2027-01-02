import { Logger } from '@nestjs/common';
import sharp, { type Sharp } from 'sharp';
import { InvalidValueError } from '../common/domain-error';
import { SharpImageSanitizer } from './sharp-image-sanitizer';

function flat(width: number, height: number): Sharp {
  return sharp({ create: { width, height, channels: 3, background: '#ffffff' } });
}

describe('SharpImageSanitizer', () => {
  let sanitizer: SharpImageSanitizer;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    sanitizer = new SharpImageSanitizer();
  });

  describe('when the JPEG carries EXIF metadata', () => {
    it('strips it from the output', async () => {
      const input = await flat(400, 300)
        .jpeg()
        .withExif({ IFD0: { Copyright: 'secret' } })
        .toBuffer();

      const output = await sanitizer.sanitize(input);
      const metadata = await sharp(output.body).metadata();

      expect((await sharp(input).metadata()).exif).toBeDefined();
      expect(metadata.exif).toBeUndefined();
      expect(output.extension).toBe('jpg');
      expect(output.contentType).toBe('image/jpeg');
    });
  });

  describe('when the image has an EXIF orientation', () => {
    it('bakes the rotation into the pixels', async () => {
      const input = await flat(400, 300).jpeg().withMetadata({ orientation: 6 }).toBuffer();

      const output = await sanitizer.sanitize(input);

      expect(output.width).toBe(300);
      expect(output.height).toBe(400);
    });
  });

  describe('when the image is larger than the output cap', () => {
    it('downscales keeping the aspect ratio', async () => {
      const input = await flat(6_000, 5_000).png().toBuffer();

      const output = await sanitizer.sanitize(input);

      expect(output.width).toBe(4_096);
      expect(output.height).toBe(3_413);
      expect(output.extension).toBe('png');
    });
  });

  describe('when the image is small but valid', () => {
    it('does not upscale it', async () => {
      const input = await flat(300, 250).webp().toBuffer();

      const output = await sanitizer.sanitize(input);

      expect(output.width).toBe(300);
      expect(output.height).toBe(250);
      expect(output.contentType).toBe('image/webp');
    });
  });

  describe('when the short side is below the minimum', () => {
    it('rejects image_too_small', async () => {
      const input = await flat(100, 100).jpeg().toBuffer();

      await expect(sanitizer.sanitize(input)).rejects.toThrow(InvalidValueError);
      await expect(sanitizer.sanitize(input)).rejects.toThrow('image_too_small');
    });
  });

  describe('when the bytes are not a decodable image', () => {
    it('rejects image_decode_failed', async () => {
      const input = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('garbage garbage garbage')]);

      await expect(sanitizer.sanitize(input)).rejects.toThrow('image_decode_failed');
    });
  });

  describe('when the image has too many pixels', () => {
    it('rejects image_too_many_pixels', async () => {
      const input = await flat(8_000, 8_000).png().toBuffer();

      await expect(sanitizer.sanitize(input)).rejects.toThrow('image_too_many_pixels');
    });
  });
});
