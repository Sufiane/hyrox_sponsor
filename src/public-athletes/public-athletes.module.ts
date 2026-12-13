import { Module } from '@nestjs/common';
import { TrustModule } from '../trust/trust.module';
import { PublicAthletesController } from './public-athletes.controller';
import { PublicAthletesDb } from './public-athletes.db';
import { PublicAthletesService } from './public-athletes.service';

@Module({
  imports: [TrustModule],
  controllers: [PublicAthletesController],
  providers: [PublicAthletesService, PublicAthletesDb],
})
export class PublicAthletesModule {}
