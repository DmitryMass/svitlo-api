import {
  BadGatewayException,
  GatewayTimeoutException,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios from 'axios';
import type { Response } from 'express';
import { WeatherController } from './weather.controller';

function example() {
  const week = Array.from({ length: 7 }, (_, i) => '2026-12-' + (18 + i));
  const hours = Array.from(
    { length: 24 },
    (_, i) => week[0] + 'T' + String(i).padStart(2, '0') + ':00',
  );
  return {
    current: {
      time: hours[0],
      temperature_2m: 0,
      apparent_temperature: -3,
      weather_code: 3,
      is_day: 0,
      wind_speed_10m: 2,
      relative_humidity_2m: 93,
    },
    hourly: {
      time: hours,
      temperature_2m: hours.map(() => 0),
      weather_code: hours.map(() => 3),
      is_day: hours.map(() => 0),
      precipitation_probability: hours.map(() => null),
    },
    daily: {
      time: week,
      sunrise: week.map((d) => d + 'T07:20'),
      sunset: week.map((d) => d + 'T15:45'),
      temperature_2m_min: week.map(() => -4),
      temperature_2m_max: week.map(() => 2),
      weather_code: week.map(() => 3),
      precipitation_probability_max: week.map(() => null),
    },
  };
}

describe('Dnipro weather', () => {
  const get = jest.spyOn(axios, 'get');
  const setHeader = jest.fn();
  const response = { setHeader } as unknown as Response;
  afterEach(() => {
    jest.useRealTimers();
    get.mockReset();
    setHeader.mockReset();
  });
  afterAll(() => get.mockRestore());

  it('shares requests, fixes city and units, and expires data at Kyiv midnight', async () => {
    jest.useFakeTimers({ now: Date.parse('2026-12-18T21:59:00Z') });
    const app = new WeatherController();
    const data = example();
    get.mockResolvedValue({ data });
    const [first, second] = await Promise.all([
      app.getWeather(response),
      app.getWeather(response),
    ]);
    expect(first).toEqual(data);
    expect(second).toBe(first);
    expect(get.mock.calls[0][0]).toBe('https://api.open-meteo.com/v1/forecast');
    expect(get.mock.calls[0][1]).toMatchObject({
      params: {
        timezone: 'Europe/Kyiv',
        wind_speed_unit: 'ms',
        forecast_days: 7,
        latitude: 48.4647,
        longitude: 35.0462,
      },
    });
    expect(setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'public, max-age=60, s-maxage=60',
    );
    await app.getWeather(response);
    expect(get).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(60_000);
    await app.getWeather(response);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('rejects misaligned arrays and permits retry without caching errors', async () => {
    const app = new WeatherController();
    const data = example();
    data.hourly.time.pop();
    get
      .mockResolvedValueOnce({ data })
      .mockResolvedValueOnce({ data: example() });
    await expect(app.getWeather(response)).rejects.toThrow(BadGatewayException);
    expect(setHeader).not.toHaveBeenCalled();
    await expect(app.getWeather(response)).resolves.toEqual(example());
  });

  it('maps network errors and timeouts', async () => {
    const app = new WeatherController();
    get
      .mockRejectedValueOnce({ isAxiosError: true, code: 'ECONNABORTED' })
      .mockRejectedValueOnce({ isAxiosError: true, code: 'ERR_NETWORK' });
    await expect(app.getWeather(response)).rejects.toThrow(
      GatewayTimeoutException,
    );
    await expect(app.getWeather(response)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(setHeader).not.toHaveBeenCalled();
  });
});
