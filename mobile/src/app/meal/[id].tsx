import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { MealEditor } from '@/components/MealEditor';
import { deleteMeal, getMeal, updateMeal, type Meal } from '@/lib/db';
import { useTheme } from '@/lib/ui';

/** Correct a meal that's already logged. */
export default function EditMeal() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const [meal, setMeal] = useState<Meal | null | undefined>(undefined);

  useEffect(() => {
    getMeal(db, Number(id)).then(setMeal);
  }, [db, id]);

  const back = () => (router.canGoBack() ? router.back() : router.navigate('/'));

  const remove = () =>
    Alert.alert('Delete meal?', meal?.label, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteMeal(db, Number(id)).then(back) },
    ]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Text style={[styles.h1, { color: t.text }]}>Edit meal</Text>
          {meal === null ? <Text style={{ color: t.muted }}>This meal no longer exists.</Text> : null}
          {meal ? (
            <>
              <Text style={{ color: t.muted, marginBottom: 12 }}>
                Logged {new Date(meal.eatenAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
              </Text>
              <MealEditor
                key={meal.id}
                initialLabel={meal.label}
                initialItems={meal.items}
                saveTitle="Save changes"
                discardTitle="Cancel"
                onSave={async (label, items) => {
                  await updateMeal(db, meal.id, label, items, new Date(meal.eatenAt));
                  back();
                }}
                onDiscard={back}
              />
              <Button title="Delete meal" variant="danger" onPress={remove} />
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  h1: { fontSize: 32, fontWeight: '800', marginBottom: 4 },
});
