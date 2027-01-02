export type SanitizedImage = {
  body: Buffer;
  extension: 'jpg' | 'png' | 'webp';
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  width: number;
  height: number;
};

export abstract class ImageSanitizer {
  abstract sanitize(body: Buffer): Promise<SanitizedImage>;
}
