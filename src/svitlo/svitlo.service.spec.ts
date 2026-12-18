import { BadGatewayException } from '@nestjs/common';
import axios from 'axios';
import { SvitloService } from './svitlo.service';

const baseURL = 'https://app.yasno.ua/api/blackout-service/public/shutdowns';
const slots = [
  { start: 0, end: 1050, type: 'NotPlanned' },
  { start: 1050, end: 1440, type: 'Definite' },
];
const today = {
  date: '2026-12-18T00:00:00+02:00',
  status: 'ScheduleApplies',
  slots,
};

describe('SvitloService', () => {
  const service = new SvitloService();
  const get = jest.spyOn(axios, 'get');

  afterEach(() => get.mockReset());
  afterAll(() => get.mockRestore());

  it('preserves dynamic groups, dates, pending days and extra fields', async () => {
    const data = {
      '17.1': {
        today,
        tomorrow: {
          date: '2026-12-19T00:00:00+02:00',
          status: 'WaitingForSchedule',
          slots: [],
        },
        updatedOn: '2026-12-18T12:45:06+00:00',
      },
      '21.3': { today: { ...today, status: 'NewStatus' }, tomorrow: null },
      metadata: { version: 4 },
    };
    get.mockResolvedValue({ data });
    await expect(service.getPlannedOutages(301)).resolves.toEqual(data);
    expect(get).toHaveBeenCalledWith(
      baseURL + '/regions/3/dsos/301/planned-outages',
      expect.objectContaining({ timeout: 10_000 }),
    );
  });

  it('selects the requested DSO in region 3, preserving the weekday map', async () => {
    const groups = { '6.2': { slots: { 0: [], 4: slots } } };
    const data = { 3: { dsos: { 303: { groups } } } };
    get.mockResolvedValue({ data });
    await expect(service.getProbableOutages(303)).resolves.toEqual(data);
    expect(get).toHaveBeenCalledWith(baseURL + '/probable-outages', {
      params: { regionId: 3, dsoId: 303 },
      timeout: 10_000,
    });
    await expect(service.getProbableOutages(301)).rejects.toThrow(
      BadGatewayException,
    );
  });

  it.each([null, '<html>Maintenance</html>', {}, { 3: { dsos: null } }])(
    'rejects unexpected payload %p',
    async (data) => {
      get.mockResolvedValue({ data });
      await expect(service.getPlannedOutages(301)).rejects.toThrow(
        BadGatewayException,
      );
      await expect(service.getProbableOutages(303)).rejects.toThrow(
        BadGatewayException,
      );
    },
  );

  it.each([
    { start: -1, end: 1 },
    { start: 1, end: 1 },
    { start: 1, end: 1441 },
    { start: '10', end: 20 },
    { start: 1049, end: 1200 },
  ])('rejects malformed or overlapping intervals %p', async (range) => {
    const invalid = [slots[0], { ...range, type: 'Definite' }];
    get.mockResolvedValue({
      data: { '1.1': { today: { ...today, slots: invalid } } },
    });
    await expect(service.getPlannedOutages(301)).rejects.toThrow(
      BadGatewayException,
    );
  });

  it.each([
    ['ECONNABORTED', undefined, 504],
    ['ETIMEDOUT', undefined, 504],
    ['ENOTFOUND', undefined, 503],
    ['ERR_BAD_RESPONSE', 503, 503],
    ['ERR_BAD_RESPONSE', 500, 502],
    ['ERR_BAD_REQUEST', 403, 502],
  ])('maps upstream error %s / %s to %i', async (code, status, expected) => {
    get.mockRejectedValue({ isAxiosError: true, code, response: { status } });
    await expect(service.getPlannedOutages(301)).rejects.toMatchObject({
      status: expected,
    });
  });

  it('preserves throttling without leaking upstream diagnostics', async () => {
    get.mockRejectedValue({
      isAxiosError: true,
      message: 'internal diagnostic',
      response: { status: 429, headers: { 'retry-after': '12' } },
    });
    await expect(service.getProbableOutages(303)).rejects.toMatchObject({
      status: 429,
      response: { retryAfter: 12, message: 'Too many requests' },
    });
  });

  it('handles a rate limit with no Retry-After header', async () => {
    get.mockRejectedValue({ isAxiosError: true, response: { status: 429 } });
    await expect(service.getPlannedOutages(301)).rejects.toMatchObject({
      status: 429,
      response: { retryAfter: 60 },
    });
  });

  it('converts an HTTP-date rate limit to a delay in seconds', async () => {
    const now = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2026-12-18T12:00:00Z'));
    try {
      get.mockRejectedValue({
        isAxiosError: true,
        response: {
          status: 429,
          headers: { 'retry-after': 'Fri, 18 Dec 2026 12:01:30 GMT' },
        },
      });
      await expect(service.getProbableOutages(303)).rejects.toMatchObject({
        status: 429,
        response: { retryAfter: 90 },
      });
    } finally {
      now.mockRestore();
    }
  });

  it.each(['12/18/2026', '2026-02-31T00:00:00+02:00'])(
    'rejects an invalid ISO calendar date %s',
    async (date) => {
      get.mockResolvedValue({
        data: { '17.1': { today: { ...today, date } } },
      });
      await expect(service.getPlannedOutages(301)).rejects.toThrow(
        BadGatewayException,
      );
    },
  );
});
