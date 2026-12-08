import { StyleSheet, Text, View } from 'react-native';

import type { RunType, SportStats } from '@/lib/coach-types';
import { RUN_TYPE } from '@/lib/runs';
import { Card, ICONS, useTheme } from '@/lib/ui';
import { fmtDistance, fmtDuration, fmtRunPace, type Units } from '@/lib/units';

const ORDER: RunType[] = ['easy', 'long', 'tempo', 'interval', 'moderate', 'unrated'];

/** Kinds of run over 4 weeks with coaching notes, and training paces from your best recent effort. */
export function RunningInsights({ stats, units: u }: { stats: SportStats; units: Units }) {
  const t = useTheme();
  const r = stats.runs;
  if (!r) return null;
  const { mix, paces } = r;
  const total = ORDER.reduce((s, k) => s + mix.counts[k], 0);
  const max = Math.max(1, ...ORDER.map((k) => mix.counts[k]));

  const notes: { text: string; warn: boolean }[] = [];
  if (mix.greyRuns)
    notes.push({
      text: `${mix.greyRuns} of ${total} runs drifted into the grey zone (mostly zone 3). A common mistake: it adds fatigue without the benefits of truly easy or truly hard running. Slow your easy runs to a pace you could chat at.`,
      warn: true,
    });
  if (mix.qualityPerWeek < 0.75)
    notes.push({ text: 'Fewer than one quality session (tempo or intervals) a week. One a week is enough for most runners to get faster.', warn: true });
  else if (mix.qualityPerWeek > 2.25)
    notes.push({ text: 'More than 2 hard sessions a week. Most runners do best on 1–2, with easy running in between.', warn: true });
  else notes.push({ text: `${mix.qualityPerWeek} quality sessions a week, within the 1–2 most runners do well on.`, warn: false });
  notes.push({
    text:
      mix.runsPerWeek < 5
        ? `At ${mix.runsPerWeek} runs a week, one hard session is already 25–33% of your runs, and that's fine: 80/20 only shows up at 6+ runs a week. Don't water down your key session to hit a ratio; keep the other runs easy.`
        : 'At this volume aim for about 80% of running easy and 20% hard (tempo and intervals).',
    warn: false,
  });

  return (
    <>
      <Card title="Your runs · last 4 weeks" icon={ICONS.workout} tint={t.training}>
        {mix.latestSpike ? (
          <View style={[styles.alert, { backgroundColor: `${t.warn}1F` }]}>
            <Text style={{ color: t.warn, fontWeight: '700' }}>⚠️ Big jump in run length</Text>
            <Text style={{ color: t.text, fontSize: 13, lineHeight: 18, marginTop: 2 }}>
              {mix.latestSpike.name ?? 'A run'} on {mix.latestSpike.date} was {fmtDistance(mix.latestSpike.distanceM, u)}, {mix.latestSpike.pct}% longer than your longest
              in the 30 days before ({fmtDistance(mix.latestSpike.prevLongestM, u)}). Single-run jumps like this are linked to more overuse injuries (Garmin study of 5,200
              runners). Build long runs up about 10% at a time.
            </Text>
          </View>
        ) : null}
        {ORDER.filter((k) => mix.counts[k]).map((k) => (
          <View key={k} style={styles.mixRow}>
            <Text style={[styles.mixLabel, { color: k === 'moderate' ? t.warn : t.text }]}>
              {RUN_TYPE[k].emoji} {RUN_TYPE[k].label}
            </Text>
            <View style={[styles.track, { backgroundColor: t.border }]}>
              <View style={{ width: `${(mix.counts[k] / max) * 100}%`, height: 8, borderRadius: 4, backgroundColor: k === 'moderate' ? t.warn : t.accent }} />
            </View>
            <Text style={[styles.mixNum, { color: t.text }]}>{mix.counts[k]}</Text>
          </View>
        ))}
        <Text style={[styles.note, { color: t.muted }]}>
          {mix.runsPerWeek} runs a week · {mix.qualityPerWeek} tempo or interval sessions a week. Types are worked out from heart-rate zones, length and
          the run&apos;s name.
        </Text>
        {notes.map((n) => (
          <Text key={n.text} style={[styles.note, { color: n.warn ? t.warn : t.muted }]}>
            {n.text}
          </Text>
        ))}
      </Card>

      {paces ? (
        <Card title="Your training paces" icon={ICONS.target} tint={t.training}>
          {[
            ['🌱 Easy & long runs', `${fmtRunPace(paces.easy[0], u).split(' ')[0]}–${fmtRunPace(paces.easy[1], u)}`],
            ['🏁 Marathon pace', fmtRunPace(paces.marathon, u)],
            ['🔥 Tempo / threshold', fmtRunPace(paces.threshold, u)],
            ['⚡ Intervals', fmtRunPace(paces.interval, u)],
          ].map(([label, value]) => (
            <View key={label} style={styles.paceRow}>
              <Text style={{ color: t.text, flex: 1 }}>{label}</Text>
              <Text style={{ color: t.text, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{value}</Text>
            </View>
          ))}
          <Text style={[styles.note, { color: t.muted }]}>
            From your best effort in the last 8 weeks: {paces.from.name ?? 'a run'}, {fmtDistance(paces.from.distanceM, u)} in {fmtDuration(paces.from.seconds)} on{' '}
            {paces.from.date} (VDOT {paces.vdot}, Jack Daniels&apos; method). Training runs usually underestimate you; a recent race or all-out time trial
            gives truer paces. Treat these as starting points and adjust for hills, heat and how the session should feel.
          </Text>
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  alert: { borderRadius: 14, padding: 12, marginBottom: 10 },
  mixRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  mixLabel: { width: 120, fontSize: 13 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  mixNum: { width: 28, textAlign: 'right', fontVariant: ['tabular-nums'] },
  paceRow: { flexDirection: 'row', paddingVertical: 6 },
  note: { fontSize: 12, marginTop: 8, lineHeight: 17 },
});
