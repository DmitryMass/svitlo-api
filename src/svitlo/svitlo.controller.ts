import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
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

  // Keep search text out of request URLs and shared caches.
  @Post('addresses/:dsoId')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async address(
    @Param('dsoId', ParseIntPipe) dsoId: number,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    response.once('close', cancel);
    try {
      return await this.svitloService.searchAddress(
        validateDsoId(dsoId),
        body,
        controller.signal,
      );
    } finally {
      response.off('close', cancel);
    }
  }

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
