import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ZoneBar } from '@/components/HeartZones';
import { RunTag } from '@/components/RunTag';
import { fmtSportPace, gymTotals, parseLocal, setSummary, SPORT_EMOJI, type DayEntry, type DaySession } from '@/lib/day';
import { Card, ICONS, useTheme } from '@/lib/ui';
import { fmtDistance, fmtLoad, type Units } from '@/lib/units';

const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const SHOW_EXERCISES = 4;

/** Small "value label" pairs in a wrapping row. */
function Facts({ items }: { items: ([string, string] | null)[] }) {
  const t = useTheme();
  const shown = items.filter((x): x is [string, string] => x !== null);
  if (!shown.length) return null;
  return (
    <View style={styles.facts}>
      {shown.map(([v, l]) => (
        <View key={l} style={styles.fact}>
          <Text style={[styles.factValue, { color: t.text }]}>{v}</Text>
          <Text style={[styles.factLabel, { color: t.muted }]}>{l}</Text>
        </View>
      ))}
    </View>
  );
}

const hrFacts = (s: DaySession | null): ([string, string] | null)[] => [
  s?.avgHR ? [String(s.avgHR), 'avg bpm'] : null,
  s?.maxHR ? [String(s.maxHR), 'max bpm'] : null,
  s?.calories ? [String(s.calories), 'kcal'] : null,
];

function CardioEntry({ s, u }: { s: DaySession; u: Units }) {
  const t = useTheme();
  const hasDistance = s.distanceM > 0;
  const te = s.aerobicTE ? `${s.aerobicTE.toFixed(1)}${s.anaerobicTE ? ` / ${s.anaerobicTE.toFixed(1)}` : ''}` : null;
  return (
    <>
      <RunTag run={s.run} units={u} detail />
      <Facts
        items={[
          hasDistance ? [s.sport === 'swimming' && u === 'kg' ? `${s.distanceM.toLocaleString()} m` : fmtDistance(s.distanceM, u), 'distance'] : null,
          [`${s.minutes} min`, 'time'],
          s.pace !== null && hasDistance ? [fmtSportPace(s.sport, s.pace, u), s.sport === 'cycling' ? 'avg speed' : 'avg pace'] : null,
          ...hrFacts(s),
          s.cadence ? [String(s.cadence), 'steps/min'] : null,
          s.swolf ? [String(s.swolf), 'SWOLF'] : null,
          s.elevationGainM && s.sport !== 'swimming' ? [`${s.elevationGainM} m`, 'climb'] : null,
          te ? [te, s.anaerobicTE ? 'aerobic / anaerobic TE' : 'training effect'] : null,
        ]}
      />
      {s.zones ? (
        <View style={{ marginTop: 8 }}>
          <ZoneBar minutes={s.zones} height={8} />
          <Text style={[styles.small, { color: t.muted, marginTop: 4 }]}>
            {s.zones.map((m, i) => (m ? `Z${i + 1} ${m}m` : null)).filter(Boolean).join(' · ')}
          </Text>
        </View>
      ) : null}
    </>
  );
}

function GymEntry({ entry, u }: { entry: Extract<DayEntry, { kind: 'gym' }>; u: Units }) {
  const t = useTheme();
  const [all, setAll] = useState(false);
  const { workout: w, watch } = entry;
  const tot = gymTotals(w);
  const exercises = all ? w.exercises : w.exercises.slice(0, SHOW_EXERCISES);
  return (
    <>
      <Facts
        items={[
          tot.minutes ? [`${tot.minutes} min`, 'time'] : null,
          [String(w.exercises.length), 'exercises'],
          [String(tot.sets), 'sets'],
          tot.volumeKg ? [fmtLoad(tot.volumeKg, u), 'volume'] : null,
          ...hrFacts(watch),
        ]}
      />
      <View style={{ marginTop: 6 }}>
        {exercises.map((ex) => (
          <View key={`${ex.index}-${ex.title}`} style={styles.exercise}>
            <Text style={{ color: t.text, flex: 1, fontSize: 13 }} numberOfLines={1}>
              {ex.title}
            </Text>
            <Text style={{ color: t.muted, fontSize: 13, fontVariant: ['tabular-nums'], marginLeft: 8, flexShrink: 1, textAlign: 'right' }}>
              {setSummary(ex, u)}
            </Text>
          </View>
        ))}
        {w.exercises.length > SHOW_EXERCISES ? (
          <Pressable onPress={() => setAll(!all)} hitSlop={8}>
            <Text style={{ color: t.accent, fontSize: 13, marginTop: 4 }}>
              {all ? 'Show less' : `Show all ${w.exercises.length} exercises`}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {watch?.zones ? (
        <View style={{ marginTop: 8 }}>
          <ZoneBar minutes={watch.zones} height={8} />
        </View>
      ) : null}
    </>
  );
}

/** Every workout on a day: runs, swims and rides from Garmin, and gym sessions from Hevy with each exercise. */
export function DayWorkouts({
  title,
  entries,
  errors,
  units,
  emptyText,
}: {
  title: string;
  entries: DayEntry[] | null;
  errors: string[];
  units: Units;
  emptyText: string;
}) {
  const t = useTheme();
  return (
    <Card title={title} icon={ICONS.workout} tint={t.training}>
      {entries === null ? (
        <Text style={{ color: t.muted }}>Loading…</Text>
      ) : entries.length === 0 ? (
        <Text style={{ color: t.muted }}>{emptyText}</Text>
      ) : (
        entries.map((e, i) => {
          const sport = e.kind === 'gym' ? 'strength' : e.session.sport;
          const name = e.kind === 'gym' ? e.workout.title : e.session.name;
          const start = e.kind === 'gym' ? new Date(e.start) : parseLocal(e.session.start);
          return (
            <View key={e.kind === 'gym' ? e.workout.id : String(e.session.id)} style={[styles.entry, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.border }]}>
              <View style={styles.head}>
                <Text style={styles.emoji}>{SPORT_EMOJI[sport]}</Text>
                <Text style={{ color: t.text, fontWeight: '700', flex: 1 }} numberOfLines={1}>
                  {name}
                </Text>
                <Text style={{ color: t.muted, fontSize: 12 }}>{time(start)}</Text>
              </View>
              {e.kind === 'gym' ? <GymEntry entry={e} u={units} /> : <CardioEntry s={e.session} u={units} />}
            </View>
          );
        })
      )}
      {errors.length ? <Text style={[styles.small, { color: t.muted, marginTop: 8 }]}>Couldn&apos;t load everything: {errors.join(' ')}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  entry: { paddingVertical: 10 },
  head: { flexDirection: 'row', alignItems: 'center' },
  emoji: { fontSize: 18, marginRight: 8 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, rowGap: 8 },
  fact: { minWidth: '25%', paddingRight: 12 },
  factValue: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  factLabel: { fontSize: 11 },
  exercise: { flexDirection: 'row', alignItems: 'center', paddingVertical: 3 },
  small: { fontSize: 12, lineHeight: 17 },
});
