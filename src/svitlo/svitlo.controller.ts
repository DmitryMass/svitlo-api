import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseIntPipe,
} from '@nestjs/common';
import { SvitloService } from './svitlo.service';
import type {
  DsoId,
  PlannedOutagesResponse,
  ProbableOutagesResponse,
} from './svitlo.types';

function validateDsoId(id: number): DsoId {
  if (id === 301 || id === 303) return id;
  throw new BadRequestException('Expected Dnipro operator 301 or 303');
}

@Controller('svitlo')
export class SvitloController {
  constructor(private readonly svitloService: SvitloService) {}

  @Get('planned-outages/:dsoId')
  async getPlannedOutages(
    @Param('dsoId', ParseIntPipe) dsoId: number,
  ): Promise<PlannedOutagesResponse> {
    return this.svitloService.getPlannedOutages(validateDsoId(dsoId));
  }

  @Get('probable-outages/:dsoId')
  async getProbableOutages(
    @Param('dsoId', ParseIntPipe) dsoId: number,
  ): Promise<ProbableOutagesResponse> {
    return this.svitloService.getProbableOutages(validateDsoId(dsoId));
  }
}
