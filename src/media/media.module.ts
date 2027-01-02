import { Module } from '@nestjs/common';
import { ImageSanitizer } from './image-sanitizer';
import { SharpImageSanitizer } from './sharp-image-sanitizer';

@Module({
  providers: [{ provide: ImageSanitizer, useClass: SharpImageSanitizer }],
  exports: [ImageSanitizer],
})
export class MediaModule {}
