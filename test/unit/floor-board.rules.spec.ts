import assert from 'node:assert/strict';
import test from 'node:test';
import {
  linePresentation,
  orderTone,
  personInitials,
  rankProductivity,
  sequenceLineClocks,
  workedMinutes,
} from '../../src/modules/dashboard/application/floor-board.rules';
import { deadlineInstant } from '../../src/modules/dashboard/application/dashboard-rules';

test('the order card is green, yellow inside the lead, and red after the promise', () => {
  const deadline = deadlineInstant('2026-10-21', '18:00');
  assert.equal(orderTone('in_production', deadline, new Date('2026-10-21T12:00:00.000Z'), 2), 'clear');
  assert.equal(orderTone('in_production', deadline, new Date('2026-10-21T19:00:00.000Z'), 2), 'soon');
  assert.equal(orderTone('in_production', deadline, new Date('2026-10-21T22:00:00.000Z'), 2), 'late');
  assert.equal(orderTone('ready_for_pickup', deadline, new Date('2026-10-21T22:00:00.000Z'), 2), 'clear');
});

test('a line turns yellow in the last 20 percent and red when the grade time is over', () => {
  assert.equal(linePresentation(30, 10, 'running').tone, 'clear');
  assert.equal(linePresentation(30, 25, 'running').tone, 'soon');
  assert.equal(linePresentation(30, 25, 'running').blink, false);
  assert.equal(linePresentation(30, 31, 'running').tone, 'late');
  assert.equal(linePresentation(30, 31, 'done').blink, true);
  assert.equal(linePresentation(30, 20, 'done').tone, 'clear');
  assert.equal(linePresentation(30, 20, 'done').blink, false);
  assert.equal(linePresentation(null, 40, 'running').tone, 'neutral');
  assert.equal(linePresentation(30, null, 'waiting').tone, 'neutral');
});

test('the next piece starts when the previous one is finished', () => {
  const picked = new Date('2026-10-21T11:00:00.000Z');
  const lines = sequenceLineClocks(
    [
      { id: 'a', itemNo: 1, estimatedMinutes: 30 },
      { id: 'b', itemNo: 2, estimatedMinutes: 60 },
      { id: 'c', itemNo: 3, estimatedMinutes: null },
    ],
    picked,
    [{ itemId: 'a', at: new Date('2026-10-21T11:40:00.000Z') }],
    new Date('2026-10-21T11:50:00.000Z'),
  );
  assert.equal(lines[0]?.phase, 'done');
  assert.equal(lines[0]?.tone, 'late');
  assert.equal(lines[0]?.blink, true);
  assert.equal(Math.round(lines[0]?.elapsedMinutes ?? 0), 40);
  assert.equal(lines[1]?.phase, 'running');
  assert.equal(lines[1]?.tone, 'clear');
  assert.equal(Math.round(lines[1]?.elapsedMinutes ?? 0), 10);
  assert.equal(lines[1]?.startedAt, '2026-10-21T11:40:00.000Z');
  assert.equal(lines[2]?.phase, 'waiting');
  assert.equal(lines[2]?.tone, 'neutral');
});

test('ranking divides grade minutes by the hours since check-in', () => {
  const rows = rankProductivity([
    { userId: 'a', displayName: 'Ana', pieces: 4, points: 60, elapsedMinutes: 60 },
    { userId: 'b', displayName: 'Bia', pieces: 1, points: 180, elapsedMinutes: 120 },
    { userId: 'c', displayName: 'Cia', pieces: 2, points: 0, elapsedMinutes: 30 },
  ]);
  assert.equal(rows[0]?.displayName, 'Bia');
  assert.equal(rows[0]?.pace, 90);
  assert.equal(rows[1]?.pace, 60);
  assert.equal(rows[2]?.pace, 0);
  assert.equal(rows[0]?.rank, 1);
});

test('worked minutes count only the part of the session inside today', () => {
  const dayStart = new Date('2026-10-21T03:00:00.000Z');
  const now = new Date('2026-10-21T15:30:00.000Z');
  const minutes = workedMinutes(
    [
      { openedAt: new Date('2026-10-20T18:00:00.000Z'), closedAt: new Date('2026-10-21T14:00:00.000Z') },
      { openedAt: new Date('2026-10-21T15:00:00.000Z'), closedAt: null },
    ],
    now,
    dayStart,
  );
  assert.equal(minutes, 11 * 60 + 30);
});

test('initials use the first and last name', () => {
  assert.equal(personInitials('Ana Silva'), 'AS');
  assert.equal(personInitials('Ana'), 'AN');
  assert.equal(personInitials('   '), '?');
});
