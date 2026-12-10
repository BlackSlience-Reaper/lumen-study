'use strict';
const scheduler = require('./scheduler.cjs');

// CRAM BEFORE THE EXAM (Lumen Study finals-week plan #14): which cards to go
// over before the project's exam, and in what order. Pure.

const DAY = 86400000;
/** A card whose memory holds for less than this many days is unstable. */
const UNSTABLE_DAYS = 7;
/** An Again or Hard within this many days is a recent struggle. */
const RECENT_DAYS = 7;

const isDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const utcDay = day => { const [y, m, d] = day.split('-').map(Number); return Date.UTC(y, m - 1, d); };

/** Whole study days from today to the exam: 0 on the day, negative after it. */
function daysUntilExam(examDay, now, dayStart = 4) {
  return Math.round((utcDay(examDay) - utcDay(scheduler.studyDay(now, dayStart))) / DAY);
}

/** When the exam's study day begins (local time, at the rollover hour). */
function examStart(examDay, dayStart = 4) {
  const [y, m, d] = examDay.split('-').map(Number);
  return +new Date(y, m - 1, d, dayStart, 0, 0, 0);
}

/**
 * The cram queue, in three groups:
 *   1. unstable — never studied, still (re)learning, or stability under a
 *      week; the weakest first (unstudied cards count as zero);
 *   2. struggled — rated Again or Hard in the past week; the latest first;
 *   3. at risk — next due only after the exam, with predicted recall on the
 *      exam day under the target retention; the lowest recall first.
 * A card sits in the first group it qualifies for. Without an exam date, or
 * once it has passed, the third group is empty. Cards due before the exam
 * and holding well are left to the normal schedule.
 *
 * cards: [{ id, schedule }]; struggles: Map(id → time of the latest Again/Hard).
 * Returns [{ id, reason: 'unstable' | 'struggled' | 'at-risk' }].
 */
function cramQueue(cards, { now, examDay = null, dayStart = 4, retention = 0.9, struggles = new Map() }) {
  const groups = { unstable: [], struggled: [], 'at-risk': [] };
  const exam = isDay(examDay) && daysUntilExam(examDay, now, dayStart) >= 0 ? examDay : null;
  const examAt = exam && examStart(exam, dayStart);
  for (const card of cards) {
    const s = card.schedule;
    if (s.state !== 2 || s.stability < UNSTABLE_DAYS) {
      groups.unstable.push({ card, key: s.state === 0 ? 0 : s.stability });
      continue;
    }
    const struggle = struggles.get(card.id);
    if (struggle !== undefined && struggle >= now - RECENT_DAYS * DAY) {
      groups.struggled.push({ card, key: -struggle });
      continue;
    }
    if (!exam) continue;
    const dueDay = s.dueDay ?? scheduler.studyDay(s.due, dayStart);
    if (dueDay <= exam) continue;
    const recall = scheduler.retrievability(s, examAt, dayStart);
    if (recall < retention) groups['at-risk'].push({ card, key: recall });
  }
  return Object.entries(groups).flatMap(([reason, list]) => list
    .sort((a, b) => a.key - b.key || a.card.schedule.due - b.card.schedule.due)
    .map(({ card }) => ({ id: card.id, reason })));
}

/** The cue to show for a card: the one rated worst last time, unrated ones
 *  between Hard and Good; the first on a tie. */
function weakestCue(cues) {
  const rank = cue => cue.latestRating ?? 2.5;
  return cues.reduce((best, cue) => (best === null || rank(cue) < rank(best) ? cue : best), null);
}

module.exports = { cramQueue, daysUntilExam, weakestCue, isDay, UNSTABLE_DAYS, RECENT_DAYS };
