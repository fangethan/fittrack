import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/lib/ui';

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  small,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  small?: boolean;
}) {
  const t = useTheme();
  const color = variant === 'danger' ? t.bad : t.accent;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        small && styles.small,
        {
          backgroundColor: variant === 'primary' ? color : 'transparent',
          borderColor: color,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}
    >
      <Text style={{ color: variant === 'primary' ? '#fff' : color, fontWeight: '700', fontSize: small ? 14 : 16 }}>{title}</Text>
    </Pressable>
  );
}

/** Row of mutually exclusive options. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const t = useTheme();
  return (
    <View style={styles.seg}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          onPress={() => onChange(o.value)}
          style={[styles.segItem, { borderColor: t.accent, backgroundColor: value === o.value ? t.accent : 'transparent' }]}
        >
          <Text style={{ color: value === o.value ? '#fff' : t.accent, fontWeight: '600', fontSize: 13 }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { flex: 1, borderRadius: 12, borderWidth: 1.5, paddingVertical: 14, alignItems: 'center' },
  small: { paddingVertical: 9, flex: 0, paddingHorizontal: 14 },
  seg: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  segItem: { flex: 1, borderWidth: 1.5, borderRadius: 10, paddingVertical: 9, alignItems: 'center' },
});
