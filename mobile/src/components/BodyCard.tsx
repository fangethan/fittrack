import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { cmToDisplay, fmtLen, latestBodyFat, trend } from '@/lib/body';
import type { Measurement } from '@/lib/db';
import type { WeightPoint } from '@/lib/energy';
import { Card, ICONS, Stat, useTheme } from '@/lib/ui';
import type { Units } from '@/lib/units';

const signed = (n: number, digits = 1) => `${n > 0 ? '+' : ''}${n.toFixed(digits)}`;

/** Body fat and waist on Today, with a shortcut to log measurements. */
export function BodyCard({ rows, weights, units: u }: { rows: Measurement[]; weights: WeightPoint[]; units: Units }) {
  const t = useTheme();
  const fat = latestBodyFat(rows, weights);
  const fatTrend = trend(rows, 'body_fat');
  const waist = trend(rows, 'waist_cm');

  return (
    <Card title="Body measurements" icon={ICONS.body} tint={t.body}>
      {fat || waist ? (
        <>
          <View style={styles.row}>
            <Stat label="body fat" value={fat ? `${fat.value.toFixed(1)}%` : '—'} />
            <Stat
              label="change"
              value={fatTrend?.change != null ? `${signed(fatTrend.change)}%` : '—'}
              color={fatTrend?.change != null ? (fatTrend.change <= 0 ? t.good : t.warn) : undefined}
            />
            <Stat label="waist" value={waist ? fmtLen(waist.latest, u) : '—'} />
          </View>
          <Text style={[styles.note, { color: t.muted }]}>
            {waist?.change != null ? `Waist ${signed(cmToDisplay(waist.change, u))} since ${waist.since}. ` : ''}
            {fat?.source === 'scale' ? 'Body fat from your smart scale. ' : ''}
            Measure at the same time of day (morning works best) so the numbers compare.
          </Text>
        </>
      ) : (
        <Text style={{ color: t.muted, lineHeight: 20 }}>
          Track body fat and measurements like waist, chest and arms. When the scale stalls, a shrinking waist shows you&apos;re still making
          progress.
        </Text>
      )}
      <View style={{ flexDirection: 'row', marginTop: 12 }}>
        <Button small title={fat || waist ? 'Log or see all' : 'Log measurements'} onPress={() => router.push('/body')} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  note: { fontSize: 12, marginTop: 10, lineHeight: 17 },
});
