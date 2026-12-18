import { Module } from '@nestjs/common';
import { SvitloController } from './svitlo.controller';
import { SvitloService } from './svitlo.service';
import { WeatherController } from './weather.controller';

@Module({
  controllers: [SvitloController, WeatherController],
  providers: [SvitloService],
})
export class SvitloModule {}
