// YASNO region 3. Each operator publishes its own group numbers.
export type DsoId = 301 | 303;
export type Group = `${number}.${number}`;

export interface OutageInterval {
  start: number; // Minutes from local midnight, end is exclusive (up to 1440).
  end: number;
  type: string; // Definite, NotPlanned, Possible or a new upstream value.
}

export interface PlannedOutageSchedule {
  slots: OutageInterval[];
  date: string;
  status: string;
}

export interface PlannedOutageGroup {
  today?: PlannedOutageSchedule | null;
  tomorrow?: PlannedOutageSchedule | null;
  updatedOn?: string | null;
}

export type PlannedOutagesResponse = Record<Group, PlannedOutageGroup>;

export interface ProbableOutageGroup {
  // Monday = 0, Sunday = 6. These are not offsets from today.
  slots: Partial<Record<0 | 1 | 2 | 3 | 4 | 5 | 6, OutageInterval[]>>;
}

export interface ProbableOutagesResponse {
  3: {
    dsos: Partial<
      Record<DsoId, { groups: Record<Group, ProbableOutageGroup> }>
    >;
  };
}
