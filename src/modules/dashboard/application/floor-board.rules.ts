import { delayKind } from './dashboard-rules';

export const LINE_ALERT_RATIO = 0.2;

export type OrderTone = 'clear' | 'soon' | 'late';
export type LinePhase = 'waiting' | 'running' | 'done';
export type LineTone = 'neutral' | OrderTone;

export type ClockLine = {
  id: string;
  itemNo: number;
  estimatedMinutes: number | null;
};

export type SequencedLine = ClockLine & {
  phase: LinePhase;
  startedAt: string | null;
  finishedAt: string | null;
  elapsedMinutes: number | null;
  remainingMinutes: number | null;
  tone: LineTone;
  blink: boolean;
};

export function orderTone(status: string, deadline: Date, now: Date, leadHours: number): OrderTone {
  const kind = delayKind(status, deadline, now, leadHours);
  if (kind === 'late') return 'late';
  if (kind === 'soon') return 'soon';
  return 'clear';
}

export function linePresentation(estimatedMinutes: number | null, elapsedMinutes: number | null, phase: LinePhase) {
  if (phase === 'waiting' || estimatedMinutes == null || estimatedMinutes <= 0 || elapsedMinutes == null) {
    return { tone: 'neutral' as const, blink: false, remainingMinutes: null as number | null };
  }
  const remaining = estimatedMinutes - elapsedMinutes;
  if (elapsedMinutes >= estimatedMinutes) {
    return { tone: 'late' as const, blink: true, remainingMinutes: 0 };
  }
  if (remaining <= estimatedMinutes * LINE_ALERT_RATIO) {
    return { tone: 'soon' as const, blink: false, remainingMinutes: remaining };
  }
  return { tone: 'clear' as const, blink: false, remainingMinutes: remaining };
}

function minutesBetween(start: Date, end: Date) {
  return Math.max(0, (end.getTime() - start.getTime()) / 60000);
}

export function sequenceLineClocks(
  lines: ClockLine[],
  pickedAt: Date | null,
  finishes: Array<{ itemId: string; at: Date }>,
  now: Date,
): SequencedLine[] {
  const ordered = [...lines].sort((left, right) => left.itemNo - right.itemNo || left.id.localeCompare(right.id));
  const finishById = new Map<string, Date>();
  for (const finish of finishes) {
    const current = finishById.get(finish.itemId);
    if (!current || finish.at.getTime() < current.getTime()) {
      finishById.set(finish.itemId, finish.at);
    }
  }
  const known = new Set(ordered.map((line) => line.id));
  const orderedFinishes = [...finishById.entries()]
    .filter(([itemId]) => known.has(itemId))
    .sort((left, right) => left[1].getTime() - right[1].getTime());

  const startById = new Map<string, Date>();
  const endById = new Map<string, Date>();
  let cursor: Date | null = pickedAt;
  if (cursor) {
    let clock: Date = cursor;
    for (const [itemId, at] of orderedFinishes) {
      startById.set(itemId, clock);
      const ended: Date = at.getTime() < clock.getTime() ? clock : at;
      endById.set(itemId, ended);
      clock = ended;
    }
    cursor = clock;
  }

  const runningId = cursor ? ordered.find((line) => !endById.has(line.id))?.id ?? null : null;
  return ordered.map((line) => {
    const started = startById.get(line.id) ?? null;
    const finished = endById.get(line.id) ?? null;
    if (started && finished) {
      const elapsedMinutes = minutesBetween(started, finished);
      return {
        ...line,
        phase: 'done',
        startedAt: started.toISOString(),
        finishedAt: finished.toISOString(),
        elapsedMinutes,
        ...linePresentation(line.estimatedMinutes, elapsedMinutes, 'done'),
      };
    }
    if (line.id === runningId && cursor) {
      const elapsedMinutes = minutesBetween(cursor, now);
      return {
        ...line,
        phase: 'running',
        startedAt: cursor.toISOString(),
        finishedAt: null,
        elapsedMinutes,
        ...linePresentation(line.estimatedMinutes, elapsedMinutes, 'running'),
      };
    }
    return {
      ...line,
      phase: 'waiting',
      startedAt: null,
      finishedAt: null,
      elapsedMinutes: null,
      remainingMinutes: null,
      tone: 'neutral',
      blink: false,
    };
  });
}

export type PaceRow = {
  userId: string;
  displayName: string;
  pieces: number;
  points: number;
  elapsedMinutes: number;
};

export function rankProductivity(rows: PaceRow[]) {
  const scored = rows.map((row) => ({
    ...row,
    pace: row.points <= 0 || row.elapsedMinutes <= 0 ? 0 : row.points / (row.elapsedMinutes / 60),
  }));
  scored.sort(
    (left, right) =>
      right.pace - left.pace ||
      right.points - left.points ||
      right.pieces - left.pieces ||
      left.displayName.localeCompare(right.displayName, 'pt-BR'),
  );
  return scored.map((row, index) => ({ ...row, rank: index + 1 }));
}

export function workedMinutes(
  sessions: Array<{ openedAt: Date; closedAt: Date | null }>,
  now: Date,
  dayStart: Date,
) {
  let total = 0;
  for (const session of sessions) {
    const start = session.openedAt > dayStart ? session.openedAt : dayStart;
    const end = session.closedAt ?? now;
    if (end > start) {
      total += (end.getTime() - start.getTime()) / 60000;
    }
  }
  return total;
}

export function personInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}
