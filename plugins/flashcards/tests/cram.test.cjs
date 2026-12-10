'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cramQueue, daysUntilExam, weakestCue } = require('../src/cram.cjs');
const { createSchedule, retrievability, studyDay } = require('../src/scheduler.cjs');

const DAY = 86400000;
const now = +new Date(2026, 11, 1, 12);
const learned = (stability, dueIn, lastAgo, extra = {}) => ({ ...createSchedule(now), state: 2, stability, difficulty: 5, reps: 3, due: now + dueIn * DAY, dueDay: studyDay(now + dueIn * DAY, 4), last_review: now - lastAgo * DAY, ...extra });
const ids = queue => queue.map(entry => `${entry.id}:${entry.reason}`);

test('recall falls with time and stability; a card never studied has none', () => {
  assert.equal(retrievability(createSchedule(now), now), 0);
  const solid = learned(60, 30, 0), shaky = learned(8, 30, 0);
  assert.ok(Math.abs(retrievability(solid, now) - 1) < 1e-9, 'just reviewed');
  assert.ok(Math.abs(retrievability(shaky, now + 8 * DAY) - 0.9) < 0.01, 'stability is the 90% point');
  assert.ok(retrievability(solid, now + 20 * DAY) > retrievability(shaky, now + 20 * DAY));
});

test('orders the unstable by stability, then recent struggles newest first, then at-risk cards by recall on exam day', () => {
  const cards = [
    { id: 'relearning', schedule: { ...learned(2, 0, 0), state: 3 } },
    { id: 'new', schedule: createSchedule(now) },
    { id: 'weak-review', schedule: learned(4, 2, 3) },
    { id: 'struggled-old', schedule: learned(30, 5, 1) },
    { id: 'struggled-new', schedule: learned(30, 5, 1) },
    { id: 'struggled-long-ago', schedule: learned(30, 5, 1) },
    { id: 'risk-low', schedule: learned(8, 25, 6) },
    { id: 'risk-mid', schedule: learned(12, 25, 6) },
    { id: 'holds', schedule: learned(90, 25, 1) },
    { id: 'due-before-exam', schedule: learned(9, 10, 6) },
  ];
  const struggles = new Map([['struggled-old', now - 3 * DAY], ['struggled-new', now - DAY], ['struggled-long-ago', now - 20 * DAY]]);
  const exam = '2026-12-15';
  assert.deepEqual(ids(cramQueue(cards, { now, examDay: exam, struggles })), [
    'new:unstable', 'relearning:unstable', 'weak-review:unstable',
    'struggled-new:struggled', 'struggled-old:struggled',
    'risk-low:at-risk', 'risk-mid:at-risk',
  ]);
  assert.deepEqual(ids(cramQueue(cards, { now, struggles })).at(-1), 'struggled-old:struggled', 'no exam date, no at-risk group');
  assert.deepEqual(ids(cramQueue(cards, { now, examDay: '2026-11-20', struggles })).at(-1), 'struggled-old:struggled', 'a past exam puts nothing at risk');
  assert.ok(ids(cramQueue(cards, { now, examDay: exam, struggles, retention: 0.5 })).every(id => !id.endsWith('at-risk')), 'a lower target keeps more cards off the list');
});

test('counts study days to the exam and picks the worst-rated cue', () => {
  assert.equal(daysUntilExam('2026-12-15', now), 14);
  assert.equal(daysUntilExam('2026-12-01', now), 0);
  assert.equal(daysUntilExam('2026-11-30', now), -1);
  assert.equal(daysUntilExam('2026-12-02', +new Date(2026, 11, 2, 2), 4), 1, 'before the rollover hour it is still yesterday');
  assert.equal(weakestCue([{ id: 'a', latestRating: 3 }, { id: 'b' }, { id: 'c', latestRating: 1 }]).id, 'c');
  assert.equal(weakestCue([{ id: 'a', latestRating: 4 }, { id: 'b' }]).id, 'b', 'unrated sits between Hard and Good');
});
