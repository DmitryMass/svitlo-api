import { BadGatewayException, BadRequestException } from '@nestjs/common';

type Search =
  | { kind: 'streets'; params: { query: string } }
  | { kind: 'houses'; params: { streetId: number; query: string } }
  | { kind: 'group'; params: { streetId: number; houseId: number } };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function id(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function queue(value: unknown): value is string | number {
  return (
    id(value) ||
    (typeof value === 'string' && /^[1-9]\d*$/.test(value) && id(Number(value)))
  );
}

export function parseSearch(body: unknown): Search {
  if (record(body)) {
    const { kind, streetId, houseId, query } = body;
    if (kind === 'group' && id(streetId) && id(houseId)) {
      return { kind, params: { streetId, houseId } };
    }
    if (typeof query === 'string' && query.length <= 100) {
      const text = query.trim();
      if (kind === 'streets' && text.length >= 2)
        return { kind, params: { query: text } };
      if (kind === 'houses' && id(streetId))
        return { kind, params: { streetId, query: text } };
    }
  }
  throw new BadRequestException('Invalid address search');
}

export function addressResult(kind: Search['kind'], data: unknown) {
  if (kind !== 'group' && Array.isArray(data)) {
    return data.map((item: unknown) => {
      if (
        !record(item) ||
        !id(item.id) ||
        typeof item.value !== 'string' ||
        !item.value.trim()
      ) {
        throw new BadGatewayException('Invalid address suggestion');
      }
      return { id: item.id, value: item.value.trim() };
    });
  }
  if (kind === 'group') {
    const group = record(data) ? data.group : data;
    const sub = record(data) ? data.subgroup : undefined;
    if (group === null || group === 0 || group === '0') return { group: null };
    if (typeof group === 'string' && /^\d+\.\d+$/.test(group)) return { group };
    if (queue(group)) {
      // Never assume the first subgroup when the operator only returns a queue.
      if (sub == null || sub === 0 || sub === '0') return { group: null };
      if (queue(sub)) {
        return { group: `${String(group)}.${String(sub)}` };
      }
    }
  }
  throw new BadGatewayException('Invalid address result');
}
