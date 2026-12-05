import { buildHistory, rangeDays } from '../../mobile/src/lib/history.ts';
import { addDays, dayKey } from '../../mobile/src/lib/energy.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const today = new Date(2026, 11, 5); // Sat 5 Dec 2026, local midnight
// A year of data: eat 2000 on logged days (skip every 7th day), burn 2500 every day, protein 150; weight 85 -> ~80 kg
const days = Array.from({ length: 365 }, (_, i) => {
  const d = addDays(today, i - 365);
  return { date: dayKey(d), intake: i % 7 === 0 ? null : 2000, protein_g: i % 7 === 0 ? null : 150, burned: 2500 };
});
const weights = Array.from({ length: 52 }, (_, i) => ({ date: addDays(today, -364 + i * 7), kg: 85 - i * 0.1 }));

const keys = rangeDays('week', today);
assert(keys.length === 7 && keys[6] === '2026-12-04' && keys[0] === '2026-11-28', `week = 28 Nov..4 Dec, today excluded (${keys[0]}..${keys[6]})`);

const w = buildHistory('week', days, weights, today);
assert(w.buckets.length === 7 && w.bucketKind === 'day', 'week: 7 daily bars');
assert(w.buckets.map(b => b.label).join('') === 'SSMTWTF', `week labels ${w.buckets.map(b => b.label).join('')}`);
assert(w.summary.avgIntake === 2000 && w.summary.avgBurn === 2500 && w.summary.avgBalance === -500, 'week averages: 2000 eaten, 2500 burned, -500');
assert(w.summary.loggedDays === 6 && w.summary.totalBalance === -3000, `skipped day excluded: ${w.summary.loggedDays} logged, net ${w.summary.totalBalance}`);

const m = buildHistory('month', days, weights, today);
assert(m.buckets.length === 30, 'month: 30 daily bars');

const h = buildHistory('6m', days, weights, today);
assert(h.bucketKind === 'week' && h.buckets.length >= 26 && h.buckets.length <= 27, `6 months: ${h.buckets.length} weekly bars`);
assert(h.buckets.every(b => new Date(b.key + 'T00:00:00').getDay() === 1 || b === h.buckets[0]), 'weekly buckets start on Monday');
assert(h.buckets.slice(1).every(b => b.avgIntake === 2000 && b.avgBalance === -500), 'weekly averages are per logged day');
assert(h.buckets.filter(b => b.label).length >= 5, `month names on ~6 bars: ${h.buckets.map(b => b.label).filter(Boolean).join(',')}`);

const y = buildHistory('year', days, weights, today);
assert(y.bucketKind === 'month' && y.buckets.length === 12 && y.buckets[0].title === 'Jan 2026' && y.buckets[0].days.length === 31, `year: ${y.buckets.length} monthly bars`);
assert(y.buckets.at(-1)!.title === 'Dec 2026' && y.buckets.at(-1)!.days.length === 4, `current month partial: ${y.buckets.at(-1)!.title}, ${y.buckets.at(-1)!.days.length} days`);
assert(y.summary.trendKgPerWeek !== null && Math.abs(y.summary.trendKgPerWeek + 0.1) < 0.01, `weight trend ${y.summary.trendKgPerWeek?.toFixed(3)} kg/wk`);
assert(y.summary.weightStartKg! > y.summary.weightEndKg!, 'weight start > end');
assert(y.buckets.filter(b => b.avgWeightKg !== null).length >= 11, 'most months have a weight dot');

const empty = buildHistory('month', [], [], today);
assert(empty.summary.loggedDays === 0 && empty.summary.avgBalance === null && empty.buckets.every(b => b.avgIntake === null), 'no data -> nulls, no crash');

// burn missing: balance only uses days with both
const noBurn = days.map((d, i) => ({ ...d, burned: i % 2 ? null : d.burned }));
const nb = buildHistory('week', noBurn, [], today);
assert(nb.summary.balanceDays < nb.summary.loggedDays && nb.summary.avgBalance === -500, 'balance only counts days with both numbers');
const first = buildHistory('year', days, weights, new Date(2027, 0, 1)); // on the 1st, current month has no completed days yet
assert(first.buckets.length === 11 || first.buckets.length === 12, `year on Jan 1: ${first.buckets.length} buckets, last ${first.buckets.at(-1)!.title}`);
