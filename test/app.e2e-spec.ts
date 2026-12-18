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

  function request(
    url: string,
    remoteAddress = '127.0.0.1',
    payload?: Record<string, unknown>,
  ) {
    return inject(
      (req, res) => {
        // Express replaces the response prototype. Keep the injected stream's capture methods.
        for (const key of ['writeHead', 'write', 'end'] as const) {
          Object.defineProperty(res, key, { value: res[key], writable: true });
        }
        app.getHttpServer().emit('request', req, res);
      },
      { method: payload ? 'POST' : 'GET', url, remoteAddress, payload },
    );
  }

  const get = (url: string, remoteAddress?: string) =>
    request(url, remoteAddress);
  const search = (body: Record<string, unknown>, dso = 301) =>
    request('/svitlo/addresses/' + dso, undefined, body);

  it.each([301, 303])(
    'searches in Dnipro and returns only a normalized group for %i',
    async (dso) => {
      upstream
        .mockResolvedValueOnce({ data: [{ id: 10, value: 'Вулиця' }] })
        .mockResolvedValueOnce({ data: [{ id: 20, value: '2-А' }] })
        .mockResolvedValueOnce({
          data:
            dso === 301
              ? { group: 17, subgroup: 1 }
              : { group: 1, subgroup: 2 },
        });
      const streets = await search(
        { kind: 'streets', query: '  Вул ', cityId: 88 },
        dso,
      );
      expect(streets.statusCode).toBe(200);
      expect(streets.headers['cache-control']).toBe('no-store');
      expect(streets.json()).toEqual([{ id: 10, value: 'Вулиця' }]);
      expect(upstream).toHaveBeenCalledWith(
        expect.stringMatching(/addresses\/v2\/streets$/),
        expect.objectContaining({
          params: { query: 'Вул', cityId: 6, regionId: 3, dsoId: dso },
        }),
      );
      expect(upstream.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
      const houses = await search(
        { kind: 'houses', streetId: 10, query: '2' },
        dso,
      );
      expect(houses.json()).toEqual([{ id: 20, value: '2-А' }]);
      const group = await search(
        { kind: 'group', streetId: 10, houseId: 20 },
        dso,
      );
      expect(group.json()).toEqual({ group: dso === 301 ? '17.1' : '1.2' });
    },
  );

  it.each([
    { kind: 'streets', query: 'a' },
    { kind: 'houses', streetId: -1, query: '' },
    { kind: 'group', streetId: 1 },
    { kind: 'other' },
  ])('blocks invalid address searches %p', async (body) => {
    expect((await search(body)).statusCode).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('distinguishes an empty list, missing subgroup and broken response', async () => {
    upstream
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: 3 })
      .mockResolvedValueOnce({ data: 'broken' });
    expect((await search({ kind: 'streets', query: 'abc' })).json()).toEqual(
      [],
    );
    expect(
      (await search({ kind: 'group', streetId: 1, houseId: 2 })).json(),
    ).toEqual({ group: null });
    expect((await search({ kind: 'streets', query: 'abc' })).statusCode).toBe(
      502,
    );
  });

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
