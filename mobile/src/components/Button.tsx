import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName, useTheme } from '@/lib/ui';

/** Primary: solid. Secondary: soft tinted fill. Danger: soft red. */
export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  small,
  icon,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  small?: boolean;
  icon?: IconName;
}) {
  const t = useTheme();
  const color = variant === 'danger' ? t.bad : t.accent;
  const solid = variant === 'primary';
  const fg = solid ? '#fff' : color;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.btn,
        small && styles.small,
        { backgroundColor: solid ? color : `${color}1F`, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 },
      ]}
    >
      {icon ? <Icon name={icon} size={small ? 14 : 17} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: '700', fontSize: small ? 14 : 16 }}>{title}</Text>
    </Pressable>
  );
}

/** Row of mutually exclusive options, styled like iOS's segmented control. */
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
    <View style={[styles.seg, { backgroundColor: t.cardAlt }]}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[styles.segItem, on && { backgroundColor: t.dark ? '#636366' : '#FFFFFF', ...styles.segOn }]}
          >
            <Text style={{ color: t.text, fontWeight: on ? '700' : '500', fontSize: 13 }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { flex: 1, flexDirection: 'row', gap: 8, borderRadius: 14, paddingVertical: 15, alignItems: 'center', justifyContent: 'center' },
  small: { paddingVertical: 9, flex: 0, paddingHorizontal: 14, borderRadius: 11 },
  seg: { flexDirection: 'row', borderRadius: 10, padding: 2, marginBottom: 14 },
  segItem: { flex: 1, borderRadius: 8, paddingVertical: 7, alignItems: 'center' },
  segOn: { shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
});
