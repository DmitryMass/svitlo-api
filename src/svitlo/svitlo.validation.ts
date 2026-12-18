import type {
  DsoId,
  PlannedOutagesResponse,
  ProbableOutagesResponse,
} from './svitlo.types';

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validDate(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\d(?:T|$)/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    return false;
  const date = value.slice(0, 10);
  return new Date(date).toISOString().startsWith(date);
}

function hasGroups(
  value: unknown,
  valid: (group: Record<string, unknown>) => boolean,
) {
  if (!isObject(value)) return false;
  const keys = Object.keys(value).filter((key) => /^\d+\.\d+$/.test(key));
  return (
    keys.length > 0 &&
    keys.every((key) => {
      const group = value[key];
      return isObject(group) && valid(group);
    })
  );
}

function validSlots(value: unknown) {
  if (!Array.isArray(value)) return false;

  let lastEnd = 0;
  return value.every((slot: unknown) => {
    if (!isObject(slot)) return false;
    const { start, end, type } = slot;
    if (
      typeof start !== 'number' ||
      !Number.isInteger(start) ||
      typeof end !== 'number' ||
      !Number.isInteger(end) ||
      start < lastEnd ||
      start >= end ||
      end > 1440 ||
      typeof type !== 'string' ||
      !type
    )
      return false;

    lastEnd = end;
    return true;
  });
}

export function isPlannedResponse(
  data: unknown,
): data is PlannedOutagesResponse {
  return hasGroups(data, ({ today, tomorrow, updatedOn }) => {
    const days = [today, tomorrow].filter((day) => day != null);
    return (
      (updatedOn == null || typeof updatedOn === 'string') &&
      days.length > 0 &&
      days.every(
        (day) =>
          isObject(day) &&
          validDate(day.date) &&
          typeof day.status === 'string' &&
          day.status.length > 0 &&
          validSlots(day.slots),
      )
    );
  });
}

export function isProbableResponse(
  data: unknown,
  dsoId: DsoId,
): data is ProbableOutagesResponse {
  if (!isObject(data) || !isObject(data[3]) || !isObject(data[3].dsos))
    return false;
  const dso = data[3].dsos[dsoId];
  return (
    isObject(dso) &&
    hasGroups(dso.groups, ({ slots }) => {
      if (!isObject(slots)) return false;
      const days = Object.keys(slots).filter((day) => /^[0-6]$/.test(day));
      return days.length > 0 && days.every((day) => validSlots(slots[day]));
    })
  );
}
