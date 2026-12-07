import { summarizeCardio, sportOf } from '../src/cardio.ts';
import { cacheTtl, GarminClient, parseToken } from '../src/garmin.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const DAY = 86_400_000;
const now = new Date('2026-12-05T18:00:00Z'); // Sat; tzOffset 300 => local Sat 13:00
const pad = (n: number) => String(n).padStart(2, '0');
const local = (ms: number) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`; };
const acts: any[] = []; let id = 1;
// 8 weeks: runs Tue/Thu/Sun, getting faster (pace 330 -> 302 s/km) at same HR; swims Wed with improving SWOLF; one strength session (excluded)
for (let wk = 0; wk < 8; wk++) {
  const monday = Date.UTC(2026, 9, 12) + wk * 7 * DAY;
  for (const d of [1, 3, 6]) {
    const t = monday + d * DAY + 7 * 3600_000; if (t > now.getTime() - 300*60_000) continue;
    const dist = d === 6 ? 12000 : 6000, pace = 330 - wk * 4;
    acts.push({ activityId: id++, activityName: d === 6 ? 'Long run' : 'Easy run', startTimeLocal: local(t), activityType: { typeKey: d === 6 ? 'running' : 'treadmill_running' },
      distance: dist, duration: dist / 1000 * pace, movingDuration: dist / 1000 * pace, averageSpeed: 1000 / pace, averageHR: 145, averageRunningCadenceInStepsPerMinute: 170, activityTrainingLoad: 60 });
  }
  const ts = monday + 2 * DAY + 6 * 3600_000;
  if (ts < now.getTime()) acts.push({ activityId: id++, activityName: 'Pool swim', startTimeLocal: local(ts), activityType: { typeKey: 'lap_swimming' },
    distance: 1500, duration: 1500 / 100 * (125 - wk), averageSwolf: 42 - wk * 0.5, averageSwimCadenceInStrokesPerMinute: 30, poolLength: 2500, averageHR: 135 });
  acts.push({ activityId: id++, activityName: 'Strength', startTimeLocal: local(monday + 4 * DAY), activityType: { typeKey: 'strength_training' }, duration: 3600 });
}
const s = summarizeCardio(acts, { now, tzOffsetMin: 300, weeks: 8 });
const run = s.sports.find(x => x.sport === 'running')!, swim = s.sports.find(x => x.sport === 'swimming')!;
assert(sportOf('strength_training') === 'strength' && !s.sports.some(x => (x.sport as string) === 'strength'), 'strength sessions left to Hevy');
assert(s.sports.map(x => x.sport).join() === 'running,swimming', `sports detected: ${s.sports.map(x => x.sport)}`);
assert(run.weeks[7].weekStart === '2026-11-30' && run.weeks[7].sessions === 2, `current week has Tue+Thu runs (${run.weeks[7].sessions})`);
assert(run.pace.recent! < run.pace.baseline!, `running faster: ${run.pace.recent} vs ${run.pace.baseline} s/km`);
assert(run.efficiency!.recent! > run.efficiency!.baseline!, `efficiency up at same HR: ${run.efficiency!.recent} vs ${run.efficiency!.baseline}`);
assert(run.longestM4w === 12000 && run.runCadenceRecent === 170, 'longest run 12 km, cadence 170');
assert(swim.swim!.poolLengthM === 25 && swim.swim!.avgSwolfRecent! < swim.swim!.avgSwolfBaseline!, `pool 25 m (cm converted), SWOLF improving ${swim.swim!.avgSwolfRecent} vs ${swim.swim!.avgSwolfBaseline}`);
assert(Math.abs(swim.pace.recent! - (125 - 6)) < 2.5, `swim pace per 100m ~${swim.pace.recent}`);
assert(s.rampRatio !== null && s.rampRatio > 0.6 && s.rampRatio < 1.3, `steady load ramp ${s.rampRatio}`);
assert(s.recent[0].start > s.recent[1].start && s.recent.length === 12, 'recent sessions newest first');

// ---- token parsing (real Garmin returns a bare JWT as text) ----
{
  const exp = 1_900_000_000;
  const jwt = ['eyJhbGciOiJSUzI1NiJ9', Buffer.from(JSON.stringify({ exp })).toString('base64url'), 'sig'].join('.');
  const t = parseToken(jwt + '\n');
  assert(t.value === jwt && t.expiresAt === exp * 1000, 'bare JWT text: token kept, expiry from exp claim');
  assert(parseToken(`"${jwt}"`).value === jwt, 'quoted JWT text accepted');
  const j = parseToken(JSON.stringify({ access_token: 'abc', expires_in: 3600 }));
  assert(j.value === 'abc' && Math.abs(j.expiresAt - Date.now() - 3600_000) < 5000, 'JSON body still accepted');
  let threw = false; try { parseToken('  '); } catch { threw = true; }
  assert(threw, 'empty token response rejected');
}

// ---- Garmin client against a stubbed API ----
const calls: { url: string; auth: string }[] = [];
let tokenCount = 0, revokeOnce = true;
const all = Array.from({ length: 150 }, (_, i) => ({ ...acts[i % acts.length], activityId: 1000 + i }));
(globalThis as any).fetch = async (url: string, init: any) => {
  const auth = init?.headers?.Authorization ?? ''; calls.push({ url, auth });
  const u = new URL(url);
  if (u.pathname.endsWith('/personal-api-key/token')) {
    if (auth !== 'ApiKey GOODKEY') return new Response('', { status: 401 });
    tokenCount++; return new Response(`tok${tokenCount}`); // Garmin sends the bare token as plain text
  }
  if (!auth.startsWith('Bearer tok')) return new Response('', { status: 401 });
  if (u.pathname.startsWith('/activitylist-service')) {
    if (revokeOnce) { revokeOnce = false; return new Response('', { status: 401 }); }
    const start = Number(u.searchParams.get('start')), limit = Number(u.searchParams.get('limit'));
    return Response.json(all.slice(start, start + limit));
  }
  if (u.pathname === '/usersummary-service/v2/dailysummaries') return Response.json({ data: [{ calendarDate: '2026-12-04', calories: { burnedActive: 650, burnedResting: 1750 }, heartRate: { restingValue: 52 } }] });
  if (u.pathname.startsWith('/metrics-service')) return Response.json([{ generic: { calendarDate: '2026-12-04', vo2MaxValue: 51, vo2MaxPreciseValue: 51.4 } }]);
  if (u.pathname.startsWith('/hrv-service')) return new Response(null, { status: 204 });
  if (u.pathname.startsWith('/sleep-service')) return Response.json([{ calendarDate: '2026-12-05', sleepTimeSeconds: 7.5 * 3600, sleepScores: { overall: { value: 82 } } }]);
  return new Response('', { status: 404 });
};
const g = new GarminClient('GOODKEY');
const list = await g.activities('2026-10-01', '2026-12-05');
assert(list.length === 150, `paged 150 activities (${calls.filter(c => c.url.includes('activitylist')).length} list calls incl. 1 retry)`);
assert(tokenCount === 2, `401 on a data call triggers exactly one fresh token (${tokenCount})`);
assert(calls[0].auth === 'ApiKey GOODKEY' && calls[1].auth === 'Bearer tok1', 'token exchange uses ApiKey, data calls use Bearer');
const w = await g.wellness('2026-11-14', '2026-12-05');
assert(w.days[0].burnedActive === 650 && w.days[0].restingHR === 52, 'daily calories + resting HR parsed');
assert(w.vo2max[0].value === 51.4 && w.hrv.length === 0 && w.sleep[0].hours === 7.5 && w.sleep[0].score === 82, 'VO2 max, empty HRV (204), sleep parsed');
const before = calls.length; await g.wellness('2026-11-14', '2026-12-05');
assert(calls.length === before, 'wellness served from 5-minute cache');
try { await new GarminClient('BAD').activities('2026-10-01', '2026-12-05'); assert(false, 'bad key throws'); }
catch (e: any) { assert(e.status === 401 && /expired/.test(e.message), 'bad key -> clear 401 message'); }

// sync button: clearing the cache makes the next request go to Garmin again; rapid repeat taps are ignored
assert(g.clearCache(1_000_000) === true, 'sync clears the cache');
const beforeSync = calls.length; await g.wellness('2026-11-14', '2026-12-05');
assert(calls.length > beforeSync, 'after sync, wellness is fetched fresh from Garmin');
assert(g.clearCache(1_003_000) === false, 'a second sync within 5 s is ignored (several screens at once)');
assert(g.clearCache(1_006_000) === true, 'sync works again after 5 s');

// cache: data that includes today is kept for a minute; past days for longer
const NOW = Date.UTC(2026, 11, 7, 12);
assert(cacheTtl('2026-12-07', 30 * 60_000, NOW) === 60_000, 'range ending today: 1 minute');
assert(cacheTtl('2026-12-06', 30 * 60_000, NOW) === 60_000, 'range ending yesterday (UTC) still counts as today in some timezones');
assert(cacheTtl('2026-11-30', 30 * 60_000, NOW) === 30 * 60_000, 'past range: the longer cache');
