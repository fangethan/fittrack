import { GarminClient } from '../src/garmin.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
(globalThis as any).fetch = async (url: string) => {
  const u = new URL(url);
  if (u.pathname.endsWith('/token')) return Response.json({ access_token: 't', expires_in: 86400 });
  if (u.pathname.startsWith('/weight-service/weight/range/2026-11-01/2026-12-05')) return Response.json({
    dailyWeightSummaries: [
      { summaryDate: '2026-12-03', latestWeight: { weight: 81.9 } },
      { summaryDate: '2026-11-28', latestWeight: { weight: 82400 } }, // grams, as older Garmin endpoints return
      { summaryDate: '2026-11-30', latestWeight: null },
    ] });
  return new Response('', { status: 404 });
};
const w = await new GarminClient('K').weights('2026-11-01', '2026-12-05');
assert(w.length === 2, 'days without a weigh-in skipped');
assert(w[0].date === '2026-11-28' && w[0].kg === 82.4, `oldest first, grams converted to kg (${w[0].kg})`);
assert(w[1].kg === 81.9, 'kilograms kept as-is');
