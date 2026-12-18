import {
  BadGatewayException,
  Controller,
  GatewayTimeoutException,
  Get,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios from 'axios';
import type { Response } from 'express';

const current = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'weather_code',
  'is_day',
  'wind_speed_10m',
] as const;
const hourly = [
  'temperature_2m',
  'weather_code',
  'is_day',
  'precipitation_probability',
] as const;
const daily = [
  'temperature_2m_min',
  'temperature_2m_max',
  'weather_code',
  'precipitation_probability_max',
] as const;
const params = {
  latitude: 48.4647,
  longitude: 35.0462,
  timezone: 'Europe/Kyiv',
  forecast_days: 7,
  wind_speed_unit: 'ms',
  current: current.join(','),
  hourly: hourly.join(','),
  daily: [...daily, 'sunrise', 'sunset'].join(','),
};

type Series<K extends string> = { time: string[] } & Record<
  K,
  (number | null)[]
>;
interface Forecast {
  current: { time: string } & Record<(typeof current)[number], number>;
  hourly: Series<(typeof hourly)[number]>;
  daily: Series<(typeof daily)[number]> & {
    sunrise: string[];
    sunset: string[];
  };
}

const stamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/;
const timestamp = (v: unknown) => typeof v === 'string' && stamp.test(v);
function series<K extends string>(data: Series<K>, keys: readonly K[]) {
  return keys.every(
    (key) =>
      Array.isArray(data[key]) &&
      data[key].length === data.time.length &&
      data[key].every((v) => v === null || Number.isFinite(v)),
  );
}

function valid(data: Forecast) {
  const d = data?.daily,
    h = data?.hourly;
  return (
    timestamp(data?.current?.time) &&
    current.every((k) => Number.isFinite(data.current[k])) &&
    Array.isArray(d?.time) &&
    d.time.length === 7 &&
    d.time.every((s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s)) &&
    [d.sunrise, d.sunset].every(
      (times) =>
        Array.isArray(times) && times.length === 7 && times.every(timestamp),
    ) &&
    series(d, daily) &&
    Array.isArray(h?.time) &&
    h.time.length >= 24 &&
    h.time.every(timestamp) &&
    series(h, hourly)
  );
}

interface Cached {
  forecast: Forecast;
  expires: number;
}

@Controller('svitlo/weather')
export class WeatherController {
  private cached?: Cached;
  private pending?: Promise<Cached>;

  @Get()
  async getWeather(@Res({ passthrough: true }) response: Response) {
    // Share a single request across clients. Half-hour boundaries also expire
    // yesterday's cached response at midnight in Kyiv.
    if (!this.cached || this.cached.expires <= Date.now()) {
      this.pending ??= this.load().finally(() => {
        this.pending = undefined;
      });
      this.cached = await this.pending;
    }
    const ttl = Math.max(
      0,
      Math.floor((this.cached.expires - Date.now()) / 1000),
    );
    response.setHeader(
      'Cache-Control',
      `public, max-age=${Math.min(60, ttl)}, s-maxage=${ttl}`,
    );
    return this.cached.forecast;
  }

  private async load(): Promise<Cached> {
    const start = Date.now();
    const halfHour = 1_800_000;
    try {
      const { data } = await axios.get<Forecast>(
        'https://api.open-meteo.com/v1/forecast',
        { params, timeout: 8000 },
      );
      if (!valid(data)) throw new BadGatewayException('Invalid weather data');
      return {
        forecast: {
          current: data.current,
          hourly: data.hourly,
          daily: data.daily,
        },
        expires: start - (start % halfHour) + halfHour,
      };
    } catch (error) {
      if (!axios.isAxiosError(error)) throw error;
      if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT')
        throw new GatewayTimeoutException('Weather request timed out');
      throw new ServiceUnavailableException('Weather forecast unavailable');
    }
  }
}
