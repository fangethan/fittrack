import { StyleSheet, Text, View } from 'react-native';

import type { RunInfo } from '@/lib/coach-types';
import { RUN_TYPE, runWarnings } from '@/lib/runs';
import { useTheme } from '@/lib/ui';
import type { Units } from '@/lib/units';

/** Kind of run as small pills (e.g. "🔥 Tempo", "⚠️ +24% distance"), optionally with the warnings spelled out. */
export function RunTag({ run, units, detail = false }: { run: RunInfo | null | undefined; units: Units; detail?: boolean }) {
  const t = useTheme();
  if (!run) return null;
  const meta = RUN_TYPE[run.type];
  const pill = (text: string, color: string) => (
    <View key={text} style={[styles.pill, { borderColor: color }]}>
      <Text style={[styles.pillText, { color }]}>{text}</Text>
    </View>
  );
  return (
    <View>
      <View style={styles.row}>
        {pill(`${meta.emoji} ${meta.label}`, run.type === 'moderate' ? t.warn : t.accent)}
        {run.grey && run.type === 'long' ? pill('⚠️ Drifted', t.warn) : null}
        {run.spike ? pill(`📈 +${run.spike.pct}% distance`, t.warn) : null}
      </View>
      {detail
        ? runWarnings(run, units).map((w) => (
            <Text key={w} style={[styles.warn, { color: t.warn }]}>
              {w}
            </Text>
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  pill: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  pillText: { fontSize: 11, fontWeight: '700' },
  warn: { fontSize: 12, lineHeight: 17, marginTop: 6 },
});
