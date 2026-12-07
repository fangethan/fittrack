import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Segmented } from '@/components/Button';
import { NumField } from '@/components/NumField';
import { getSettings, saveSettings, type Goals, type Settings } from '@/lib/db';
import { activeFocus, FOCUS, FOCUS_IDS, MAX_FOCUS, type FocusId } from '@/lib/focus';
import { Card, useTheme } from '@/lib/ui';
import { fromDisplay, toDisplay } from '@/lib/units';

export default function GoalsScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [s, setS] = useState<Settings | null>(null);

  useFocusEffect(
    useCallback(() => {
      getSettings(db).then(setS);
    }, [db]),
  );

  if (!s) return <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} />;
  const u = s.units;
  const g = s.goals;
  const setGoals = (patch: (g: Goals) => Goals) => setS({ ...s, goals: patch(s.goals) });
  const w = (kg: number | null) => (kg === null ? null : toDisplay(kg, u));
  const kg = (v: number | null) => (v === null ? null : fromDisplay(v, u));
  const input = [styles.input, { color: t.text, borderColor: t.border }];
  const muted = { color: t.muted, fontSize: 12, lineHeight: 17, marginTop: 4 };

  const picked = g.training;
  const inferred = activeFocus(g);
  const toggleFocus = (id: FocusId) =>
    setGoals((x) => ({
      ...x,
      training: x.training.includes(id) ? x.training.filter((f) => f !== id) : x.training.length >= MAX_FOCUS ? x.training : [...x.training, id],
    }));

  const save = async () => {
    await saveSettings(db, s);
    if (router.canGoBack()) router.back();
    else router.navigate('/settings');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Text style={[styles.h1, { color: t.text }]}>Your goals</Text>
          <Text style={{ color: t.muted, marginBottom: 14, lineHeight: 20 }}>
            The coach compares your data against these. Fill in what matters to you and leave the rest blank.
          </Text>

          <Card title="What are you training for?">
            <Text style={[muted, { marginTop: 0, marginBottom: 10 }]}>
              Pick up to {MAX_FOCUS}, most important first. Today and Training show the stats that matter for these first.
            </Text>
            <View style={styles.chips}>
              {FOCUS_IDS.map((id) => {
                const n = picked.indexOf(id);
                const on = n >= 0;
                const full = !on && picked.length >= MAX_FOCUS;
                return (
                  <Pressable
                    key={id}
                    onPress={() => toggleFocus(id)}
                    disabled={full}
                    style={[styles.chip, { borderColor: on ? t.accent : t.border, backgroundColor: on ? t.accent : 'transparent', opacity: full ? 0.4 : 1 }]}
                  >
                    <Text style={{ color: on ? '#fff' : t.text, fontWeight: '700' }}>
                      {on ? `${n + 1}. ` : ''}
                      {FOCUS[id].emoji} {FOCUS[id].label}
                    </Text>
                    <Text style={{ color: on ? '#ffffffcc' : t.muted, fontSize: 11, marginTop: 2 }}>{FOCUS[id].hint}</Text>
                  </Pressable>
                );
              })}
            </View>
            {!picked.length ? (
              <Text style={muted}>
                Nothing picked, so FitTrack uses {FOCUS[inferred.ids[0]].label.toLowerCase()} from your body goal below.
              </Text>
            ) : null}
          </Card>

          <Card title="Body">
            <Segmented
              value={g.body.goal}
              onChange={(goal) => setGoals((x) => ({ ...x, body: { ...x.body, goal } }))}
              options={[
                { value: 'lose', label: 'Lose fat' },
                { value: 'maintain', label: 'Maintain' },
                { value: 'gain', label: 'Build muscle' },
              ]}
            />
            <View style={styles.fields}>
              {g.body.goal !== 'maintain' ? (
                <NumField
                  label={`Daily ${g.body.goal === 'lose' ? 'deficit' : 'surplus'} (kcal)`}
                  value={g.body.targetDelta}
                  onChange={(v) => setGoals((x) => ({ ...x, body: { ...x.body, targetDelta: v ?? 0 } }))}
                  width={90}
                />
              ) : null}
              <NumField
                label={`Target weight (${u})`}
                value={w(g.body.targetWeightKg)}
                onChange={(v) => setGoals((x) => ({ ...x, body: { ...x.body, targetWeightKg: kg(v) } }))}
                width={90}
                decimals={1}
              />
            </View>
            <Text style={[muted, { marginTop: 0 }]}>Target date (optional, YYYY-MM-DD)</Text>
            <TextInput
              value={g.body.targetDate ?? ''}
              onChangeText={(v) => setGoals((x) => ({ ...x, body: { ...x.body, targetDate: v.trim() || null } }))}
              placeholder="2027-06-01"
              placeholderTextColor={t.muted}
              style={input}
            />
            <Text style={muted}>
              500 kcal/day is roughly 0.45 kg (1 lb) a week. Sustainable fat loss is about 0.5–1% of bodyweight per week; lean muscle gain
              about 0.25–0.5%.
            </Text>
          </Card>

          <Card title="Diet">
            <NumField
              label="Protein (g per kg bodyweight)"
              value={g.diet.proteinPerKg}
              onChange={(v) => setGoals((x) => ({ ...x, diet: { ...x.diet, proteinPerKg: v ?? 1.8 } }))}
              width={70}
              decimals={1}
            />
            <Text style={muted}>1.6–2.2 g/kg supports muscle; aim higher (2.0–2.4) during a deficit.</Text>
            <TextInput
              value={g.diet.notes}
              onChangeText={(v) => setGoals((x) => ({ ...x, diet: { ...x.diet, notes: v } }))}
              placeholder="Diet notes, e.g. vegetarian, intermittent fasting, no dairy"
              placeholderTextColor={t.muted}
              style={[...input, { marginTop: 10 }]}
            />
          </Card>

          <Card title="Gym">
            <Segmented
              value={g.gym.focus ?? 'general'}
              onChange={(focus) => setGoals((x) => ({ ...x, gym: { ...x.gym, focus } }))}
              options={[
                { value: 'strength', label: 'Strength' },
                { value: 'hypertrophy', label: 'Muscle size' },
                { value: 'general', label: 'General' },
              ]}
            />
            <NumField
              label="Sessions per week"
              value={g.gym.sessionsPerWeek}
              onChange={(v) => setGoals((x) => ({ ...x, gym: { ...x.gym, sessionsPerWeek: v } }))}
              width={60}
            />
            <Text style={[muted, { marginTop: 6, marginBottom: 6 }]}>Lift targets (e.g. Bench Press, {u === 'kg' ? '100' : '225'} {u} × 1)</Text>
            {g.gym.liftTargets.map((lt, i) => (
              <View key={i} style={styles.liftRow}>
                <TextInput
                  value={lt.name}
                  onChangeText={(v) =>
                    setGoals((x) => ({ ...x, gym: { ...x.gym, liftTargets: x.gym.liftTargets.map((l, j) => (j === i ? { ...l, name: v } : l)) } }))
                  }
                  placeholder="Exercise"
                  placeholderTextColor={t.muted}
                  style={[...input, { flex: 1, marginBottom: 0, marginRight: 8 }]}
                />
                <NumField
                  value={w(lt.weightKg)}
                  suffix={u}
                  decimals={1}
                  width={60}
                  onChange={(v) =>
                    setGoals((x) => ({
                      ...x,
                      gym: { ...x.gym, liftTargets: x.gym.liftTargets.map((l, j) => (j === i ? { ...l, weightKg: kg(v) ?? 0 } : l)) },
                    }))
                  }
                />
                <NumField
                  value={lt.reps}
                  suffix="reps"
                  width={40}
                  onChange={(v) =>
                    setGoals((x) => ({ ...x, gym: { ...x.gym, liftTargets: x.gym.liftTargets.map((l, j) => (j === i ? { ...l, reps: v ?? 1 } : l)) } }))
                  }
                />
                <Pressable
                  hitSlop={8}
                  onPress={() => setGoals((x) => ({ ...x, gym: { ...x.gym, liftTargets: x.gym.liftTargets.filter((_, j) => j !== i) } }))}
                >
                  <Text style={{ color: t.bad, fontSize: 20 }}>×</Text>
                </Pressable>
              </View>
            ))}
            <Button
              small
              variant="secondary"
              title="+ Add lift target"
              onPress={() => setGoals((x) => ({ ...x, gym: { ...x.gym, liftTargets: [...x.gym.liftTargets, { name: '', weightKg: 0, reps: 1 }] } }))}
            />
          </Card>

          <Card title="Cardio">
            <View style={styles.fields}>
              <NumField
                label={`Running per week (${u === 'kg' ? 'km' : 'mi'})`}
                value={g.cardio.runKmPerWeek === null ? null : u === 'kg' ? g.cardio.runKmPerWeek : g.cardio.runKmPerWeek / 1.60934}
                onChange={(v) =>
                  setGoals((x) => ({ ...x, cardio: { ...x.cardio, runKmPerWeek: v === null ? null : u === 'kg' ? v : v * 1.60934 } }))
                }
                width={80}
                decimals={1}
              />
              <NumField
                label="Swimming per week (m)"
                value={g.cardio.swimMPerWeek}
                onChange={(v) => setGoals((x) => ({ ...x, cardio: { ...x.cardio, swimMPerWeek: v } }))}
                width={80}
              />
            </View>
            <TextInput
              value={g.cardio.raceGoal}
              onChangeText={(v) => setGoals((x) => ({ ...x, cardio: { ...x.cardio, raceGoal: v } }))}
              placeholder="Race or time goal, e.g. sub-25 min 5K by March, swim 1.5 km non-stop"
              placeholderTextColor={t.muted}
              style={input}
            />
          </Card>

          <Card title="Anything else">
            <TextInput
              value={g.notes}
              onChangeText={(v) => setGoals((x) => ({ ...x, notes: v }))}
              multiline
              placeholder="Injuries, schedule limits, what you enjoy, e.g. 'bad left knee, can train Mon/Wed/Fri/Sat'"
              placeholderTextColor={t.muted}
              style={[...input, { minHeight: 80, textAlignVertical: 'top' }]}
            />
          </Card>

          <Card title="About you (optional)">
            <Segmented
              value={s.profile.sex ?? 'other'}
              onChange={(sex) => setS({ ...s, profile: { ...s.profile, sex } })}
              options={[
                { value: 'male', label: 'Male' },
                { value: 'female', label: 'Female' },
                { value: 'other', label: 'Prefer not to say' },
              ]}
            />
            <View style={styles.fields}>
              <NumField label="Age" value={s.profile.age} onChange={(v) => setS({ ...s, profile: { ...s.profile, age: v } })} width={60} />
              <NumField
                label="Height (cm)"
                value={s.profile.heightCm}
                onChange={(v) => setS({ ...s, profile: { ...s.profile, heightCm: v } })}
                width={70}
              />
            </View>
          </Card>

          <View style={{ flexDirection: 'row' }}>
            <Button title="Save goals" onPress={save} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  h1: { fontSize: 32, fontWeight: '800', marginBottom: 6 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10, fontSize: 15, marginBottom: 10 },
  fields: { flexDirection: 'row', flexWrap: 'wrap' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1.5, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10, width: '48%' },
  liftRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
});
