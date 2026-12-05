import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '@/lib/ui';

/** Numeric input that lets you type freely ("1.", "") and reports parsed numbers. */
export function NumField({
  label,
  value,
  onChange,
  suffix,
  width = 72,
  decimals = 0,
}: {
  label?: string;
  value: number | null;
  onChange: (n: number | null) => void;
  suffix?: string;
  width?: number;
  decimals?: number;
}) {
  const t = useTheme();
  const fmt = (n: number | null) => (n === null ? '' : String(Number(n.toFixed(decimals))));
  const [text, setText] = useState(fmt(value));
  const [lastValue, setLastValue] = useState(value);

  // Follow outside changes (e.g. grams rescaling calories) without clobbering what's being typed.
  if (value !== lastValue) {
    setLastValue(value);
    const parsed = text === '' ? null : Number(text);
    if (parsed === null ? value !== null : value === null || Math.abs(parsed - value) > 10 ** -decimals / 2) setText(fmt(value));
  }

  return (
    <View style={styles.wrap}>
      {label ? <Text style={[styles.label, { color: t.muted }]}>{label}</Text> : null}
      <View style={styles.row}>
        <TextInput
          value={text}
          onChangeText={(s) => {
            const clean = s.replace(/[^0-9.]/g, '');
            setText(clean);
            const n = clean === '' ? null : Number(clean);
            if (n === null || Number.isFinite(n)) onChange(n);
          }}
          keyboardType="decimal-pad"
          style={[styles.input, { width, color: t.text, borderColor: t.border }]}
        />
        {suffix ? <Text style={{ color: t.muted, marginLeft: 4 }}>{suffix}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginRight: 10, marginBottom: 8 },
  label: { fontSize: 11, marginBottom: 3 },
  row: { flexDirection: 'row', alignItems: 'center' },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
