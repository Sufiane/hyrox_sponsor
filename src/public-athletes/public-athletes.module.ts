import { Module } from '@nestjs/common';
import { TrustModule } from '../trust/trust.module';
import { AthleteSearchController } from './search/athlete-search.controller';
import { AthleteSearchDb } from './search/athlete-search.db';
import { AthleteSearchService } from './search/athlete-search.service';
import { PublicAthletesController } from './public-athletes.controller';
import { PublicAthletesDb } from './public-athletes.db';
import { PublicAthletesService } from './public-athletes.service';

@Module({
  imports: [TrustModule],
  controllers: [PublicAthletesController, AthleteSearchController],
  providers: [PublicAthletesService, PublicAthletesDb, AthleteSearchService, AthleteSearchDb],
})
export class PublicAthletesModule {}
