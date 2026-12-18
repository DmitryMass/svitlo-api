import {
  BadGatewayException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios from 'axios';
import { addressResult, parseSearch } from './address';
import type {
  DsoId,
  PlannedOutagesResponse,
  ProbableOutagesResponse,
} from './svitlo.types';
import { isPlannedResponse, isProbableResponse } from './svitlo.validation';

function retryDelay(value: unknown): number {
  const seconds = Number(value);
  if (Number.isSafeInteger(seconds) && seconds > 0) return seconds;
  const end = typeof value === 'string' ? Date.parse(value) : NaN;
  const delay = Math.ceil((end - Date.now()) / 1000);
  return delay > 0 ? delay : 60;
}

@Injectable()
export class SvitloService {
  private readonly baseURL =
    'https://app.yasno.ua/api/blackout-service/public/shutdowns';
  private readonly regionId = 3;

  async getPlannedOutages(dsoId: DsoId): Promise<PlannedOutagesResponse> {
    const data = await this.fetchOutages(
      `/regions/${this.regionId}/dsos/${dsoId}/planned-outages`,
    );
    if (!isPlannedResponse(data)) {
      throw new BadGatewayException('Invalid planned schedule');
    }
    return data;
  }

  async getProbableOutages(dsoId: DsoId): Promise<ProbableOutagesResponse> {
    const data = await this.fetchOutages('/probable-outages', {
      regionId: this.regionId,
      dsoId,
    });
    if (!isProbableResponse(data, dsoId)) {
      throw new BadGatewayException('Invalid probable schedule');
    }
    return data;
  }

  async searchAddress(dsoId: DsoId, body: unknown, signal: AbortSignal) {
    const { kind, params } = parseSearch(body);
    const data = await this.fetchOutages(
      '/addresses/v2/' + kind,
      { regionId: this.regionId, cityId: 6, dsoId, ...params },
      signal,
    );
    return addressResult(kind, data);
  }

  private async fetchOutages(
    path: string,
    params?: Record<string, number | string>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    try {
      const { data } = await axios.get<unknown>(this.baseURL + path, {
        params,
        signal,
        timeout: 10_000,
      });
      return data;
    } catch (error) {
      if (!axios.isAxiosError(error)) throw error;

      const status = error.response?.status;
      if (status === 429) {
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            message: 'Too many requests',
            retryAfter: retryDelay(error.response?.headers?.['retry-after']),
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (
        error.code === 'ECONNABORTED' ||
        error.code === 'ETIMEDOUT' ||
        status === 504
      ) {
        throw new GatewayTimeoutException('Schedule provider timed out');
      }
      if (!status || status === 503) {
        throw new ServiceUnavailableException('Schedule provider unavailable');
      }
      throw new BadGatewayException('Schedule request failed');
    }
  }
}
