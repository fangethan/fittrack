// FitTrack's design system: colors, cards, stats, icons, rings and bars. Colors follow iOS system colors so the app
// sits naturally next to Apple Fitness and Health, with one color per kind of data so a glance says what you're looking at.
import { router, type Href } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

export type Theme = ReturnType<typeof useTheme>;

export function useTheme() {
  const dark = useColorScheme() === 'dark';
  return {
    dark,
    bg: dark ? '#000000' : '#F2F2F7',
    card: dark ? '#1C1C1E' : '#FFFFFF',
    /** Inset surfaces inside a card: inputs, segmented-control tracks, chips. */
    cardAlt: dark ? '#2C2C2E' : '#F2F2F7',
    text: dark ? '#FFFFFF' : '#000000',
    muted: dark ? '#8E8E93' : '#6C6C70',
    border: dark ? '#38383A' : '#E5E5EA',
    accent: dark ? '#0A84FF' : '#007AFF',
    good: dark ? '#30D158' : '#1E9E4A',
    warn: dark ? '#FF9F0A' : '#D97800',
    bad: dark ? '#FF453A' : '#FF3B30',
    // One color per kind of data.
    energy: dark ? '#FF6B2C' : '#F25C1A',
    protein: dark ? '#BF5AF2' : '#AF52DE',
    carbs: dark ? '#64D2FF' : '#0A9FD8',
    fat: dark ? '#FF375F' : '#FF2D55',
    training: dark ? '#30D158' : '#1E9E4A',
    recovery: dark ? '#5E5CE6' : '#5856D6',
    body: dark ? '#FFD60A' : '#C79A00',
  };
}

/** An SF Symbol on iPhone, a Material Symbol on Android. */
export type IconName = { sf: SymbolViewProps['name'] & string; md: string };

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  return (
    <SymbolView
      name={{ ios: name.sf, android: name.md, web: name.md } as SymbolViewProps['name']}
      size={size}
      tintColor={color}
      weight="semibold"
      style={{ width: size, height: size }}
    />
  );
}

/** Icons used across the app, in one place so screens stay consistent. */
export const ICONS = {
  energy: { sf: 'flame.fill', md: 'local_fire_department' },
  food: { sf: 'fork.knife', md: 'restaurant' },
  protein: { sf: 'bolt.fill', md: 'bolt' },
  workout: { sf: 'figure.run', md: 'directions_run' },
  gym: { sf: 'dumbbell.fill', md: 'fitness_center' },
  steps: { sf: 'shoeprints.fill', md: 'footprint' },
  heart: { sf: 'heart.fill', md: 'favorite' },
  sleep: { sf: 'bed.double.fill', md: 'bed' },
  weight: { sf: 'scalemass.fill', md: 'monitor_weight' },
  body: { sf: 'figure.arms.open', md: 'accessibility_new' },
  trophy: { sf: 'trophy.fill', md: 'emoji_events' },
  trend: { sf: 'chart.line.uptrend.xyaxis', md: 'trending_up' },
  target: { sf: 'target', md: 'track_changes' },
  calendar: { sf: 'calendar', md: 'calendar_month' },
  settings: { sf: 'gearshape.fill', md: 'settings' },
  sync: { sf: 'arrow.triangle.2.circlepath', md: 'sync' },
  plus: { sf: 'plus', md: 'add' },
  chevron: { sf: 'chevron.right', md: 'chevron_right' },
  back: { sf: 'chevron.left', md: 'chevron_left' },
  camera: { sf: 'camera.fill', md: 'photo_camera' },
  sparkles: { sf: 'sparkles', md: 'auto_awesome' },
  warning: { sf: 'exclamationmark.triangle.fill', md: 'warning' },
  wifiOff: { sf: 'wifi.slash', md: 'wifi_off' },
} satisfies Record<string, IconName>;

/** The large screen title, with an optional line above it (e.g. the date) and buttons on the right. */
export function ScreenHeader({ title, eyebrow, right }: { title: string; eyebrow?: string; right?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.header}>
      <View style={{ flex: 1 }}>
        {eyebrow ? <Text style={[styles.eyebrow, { color: t.muted }]}>{eyebrow}</Text> : null}
        <Text style={[styles.h1, { color: t.text }]} numberOfLines={1} adjustsFontSizeToFit>
          {title}
        </Text>
      </View>
      {right ? <View style={styles.headerRight}>{right}</View> : null}
    </View>
  );
}

/** "‹ Back" for screens that open on top. Goes to `fallback` when there's nothing to go back to (e.g. opened from a link). */
export function BackButton({ fallback = '/' }: { fallback?: Href }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => (router.canGoBack() ? router.back() : router.navigate(fallback))}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel="Back"
      style={({ pressed }) => [styles.back, pressed && { opacity: 0.5 }]}
    >
      <Icon name={ICONS.back} size={17} color={t.accent} />
      <Text style={{ color: t.accent, fontSize: 17 }}>Back</Text>
    </Pressable>
  );
}

/** A round icon button, e.g. settings or sync in a screen header. */
export function IconButton({ icon, onPress, color, label, disabled }: { icon: IconName; onPress: () => void; color?: string; label: string; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={6}
      style={({ pressed }) => [styles.iconBtn, { backgroundColor: t.card, opacity: disabled ? 0.5 : pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} size={18} color={color ?? t.accent} />
    </Pressable>
  );
}

/**
 * A card. `title` gets an optional icon in the card's `tint` color; `right` sits at the end of the title row
 * (e.g. "See all"); `onPress` makes the whole card tappable.
 */
export function Card({
  title,
  icon,
  tint,
  right,
  onPress,
  style,
  children,
}: {
  title?: string;
  icon?: IconName;
  tint?: string;
  right?: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const t = useTheme();
  const color = tint ?? t.accent;
  const head =
    title || right ? (
      <View style={styles.cardHead}>
        {icon ? <Icon name={icon} size={15} color={color} /> : null}
        {title ? <Text style={[styles.cardTitle, { color: icon ? color : t.text }]}>{title}</Text> : <View />}
        <View style={{ flex: 1 }} />
        {right}
        {onPress && !right ? <Icon name={ICONS.chevron} size={13} color={t.muted} /> : null}
      </View>
    ) : null;
  const box = [styles.card, { backgroundColor: t.card }, style];
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [box, pressed && { opacity: 0.7 }]}>
        {head}
        {children}
      </Pressable>
    );
  }
  return (
    <View style={box}>
      {head}
      {children}
    </View>
  );
}

/** A big number with a small label under it. */
export function Stat({ label, value, color, unit, align = 'center' }: { label: string; value: string; color?: string; unit?: string; align?: 'center' | 'left' }) {
  const t = useTheme();
  return (
    <View style={[styles.stat, align === 'left' && { alignItems: 'flex-start' }]}>
      <Text style={[styles.statValue, { color: color ?? t.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {value}
        {unit ? <Text style={[styles.statUnit, { color: t.muted }]}>{` ${unit}`}</Text> : null}
      </Text>
      <Text style={[styles.statLabel, { color: t.muted }]} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

/** Small explanatory text at the bottom of a card. */
export function Note({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <Text style={[styles.note, { color: t.muted }, style as object]}>{children}</Text>;
}

/** A coloured banner for errors, warnings and offline notices. */
export function Banner({ kind, children }: { kind: 'error' | 'warn' | 'info'; children: ReactNode }) {
  const t = useTheme();
  const color = kind === 'error' ? t.bad : kind === 'warn' ? t.warn : t.accent;
  return (
    <View style={[styles.banner, { backgroundColor: `${color}1F` }]}>
      <Icon name={kind === 'info' ? ICONS.sparkles : ICONS.warning} size={16} color={color} />
      <Text style={[styles.bannerText, { color: t.text }]}>{children}</Text>
    </View>
  );
}

/** A ring that fills clockwise from the top, like Apple's activity rings. `progress` 0–1; above 1 it shows full. */
export function ProgressRing({
  progress,
  size = 160,
  stroke = 16,
  color,
  track,
  children,
}: {
  progress: number;
  size?: number;
  stroke?: number;
  color: string;
  track?: string;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track ?? `${color}33`} strokeWidth={stroke} fill="none" />
        {p > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${c} ${c}`}
            strokeDashoffset={c * (1 - p)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Svg>
      {children}
    </View>
  );
}

/** A labelled horizontal progress bar, e.g. "Protein 96 / 150 g". Without a target it shows just the amount. */
export function ProgressBar({ label, value, target, unit, color }: { label: string; value: number; target?: number | null; unit: string; color: string }) {
  const t = useTheme();
  const pct = target ? Math.min(1, value / target) : 0;
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.barHead}>
        <Text style={[styles.barLabel, { color: t.text }]}>{label}</Text>
        <Text style={[styles.barValue, { color: t.muted }]}>
          <Text style={{ color: t.text, fontWeight: '700' }}>{Math.round(value)}</Text>
          {target ? ` / ${Math.round(target)}` : ''} {unit}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: `${color}33` }]}>
        <View style={{ width: `${(target ? pct : value > 0 ? 1 : 0) * 100}%`, height: '100%', borderRadius: 4, backgroundColor: color }} />
      </View>
    </View>
  );
}

/** A small rounded label. */
export function Pill({ text, color }: { text: string; color: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: `${color}26` }]}>
      <Text style={[styles.pillText, { color }]}>{text}</Text>
    </View>
  );
}

/** Shared layout values so screens line up. */
/** Bottom padding for scrolling tab screens, so the last button clears the floating tab bar. */
export const TAB_BAR_CLEARANCE = 120;

export const layout = StyleSheet.create({
  screen: { paddingHorizontal: 16, paddingBottom: TAB_BAR_CLEARANCE },
  row: { flexDirection: 'row' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-end', paddingTop: 8, marginBottom: 16, gap: 12 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 4 },
  eyebrow: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 2 },
  h1: { fontSize: 34, fontWeight: '800', letterSpacing: -0.6 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingTop: 4, marginBottom: 4 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 20, padding: 16, marginBottom: 14 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 12 },
  cardTitle: { fontSize: 15, fontWeight: '700', letterSpacing: -0.2 },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.4 },
  statUnit: { fontSize: 13, fontWeight: '600' },
  statLabel: { fontSize: 12, marginTop: 2, textAlign: 'center' },
  note: { fontSize: 12, marginTop: 12, lineHeight: 17 },
  banner: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderRadius: 14, padding: 12, marginBottom: 14 },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 18 },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  barLabel: { fontSize: 13, fontWeight: '600' },
  barValue: { fontSize: 13, fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  pill: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' },
  pillText: { fontSize: 11, fontWeight: '700' },
});
