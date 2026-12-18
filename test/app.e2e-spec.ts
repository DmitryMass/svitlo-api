import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import axios from 'axios';
import inject from 'light-my-request';
import { AppModule } from '../src/app.module';

describe('HTTP API', () => {
  let app: INestApplication<Server>;
  const upstream = jest.spyOn(axios, 'get');

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(() => upstream.mockReset());
  afterAll(async () => {
    upstream.mockRestore();
    await app.close();
  });

  function get(url: string, remoteAddress = '127.0.0.1') {
    return inject(
      (req, res) => {
        // Express replaces the response prototype. Keep the injected stream's capture methods.
        for (const key of ['writeHead', 'write', 'end'] as const) {
          Object.defineProperty(res, key, { value: res[key], writable: true });
        }
        app.getHttpServer().emit('request', req, res);
      },
      { method: 'GET', url, remoteAddress },
    );
  }

  it('GET /', async () => {
    const response = await get('/');
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('Hello World!');
  });

  it.each([301, 303])('returns both public formats for DSO %i', async (id) => {
    const group = id === 301 ? '17.1' : '5.2';
    const slots = [{ start: 0, end: 1440, type: 'NotPlanned' }];
    const today = {
      date: '2026-12-18T00:00:00+02:00',
      status: 'ScheduleApplies',
      slots,
    };
    const plan = { [group]: { today } };
    const groups = { [group]: { slots: { 4: slots } } };
    const forecast = { 3: { dsos: { [id]: { groups } } } };
    upstream
      .mockResolvedValueOnce({ data: plan })
      .mockResolvedValueOnce({ data: forecast });

    const daily = await get(`/svitlo/planned-outages/${id}`);
    const weekly = await get(`/svitlo/probable-outages/${id}`);
    expect(daily.statusCode).toBe(200);
    expect(weekly.statusCode).toBe(200);
    expect(daily.json()).toEqual(plan);
    expect(weekly.json()).toEqual(forecast);
  });

  it.each([
    'planned-outages/902',
    'probable-outages/invalid',
    'planned-outages/301.5',
  ])('rejects /svitlo/%s locally', async (path) => {
    const response = await get('/svitlo/' + path);
    expect(response.statusCode).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('does not return a successful HTML response from upstream as a schedule', async () => {
    upstream.mockResolvedValue({ data: '<html>Unavailable</html>' });
    const response = await get('/svitlo/planned-outages/301');
    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ statusCode: 502 });
  });

  it('enforces 50 requests per minute and returns a retry delay', async () => {
    for (let i = 0; i < 50; i++) {
      expect((await get('/', '127.0.0.2')).statusCode).toBe(200);
    }
    const blocked = await get('/', '127.0.0.2');
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });
});
