import type { WeightPoint } from '../energy';

export type DailyBurn = {
  date: string; // YYYY-MM-DD local
  active: number; // kcal
  resting: number; // kcal
};

/**
 * Platform health store: Apple Health on iOS, Health Connect on Android.
 * Used for weigh-ins (and calories burned when Garmin isn't connected directly).
 */
export interface HealthSource {
  name: string;
  /** False when this build left the health store out (iOS without USE_HEALTHKIT=1, or web). */
  enabled: boolean;
  isAvailable(): Promise<boolean>;
  requestPermissions(): Promise<boolean>;
  /** One entry per local day in [start, end). */
  dailyBurn(start: Date, end: Date): Promise<DailyBurn[]>;
  weights(start: Date, end: Date): Promise<WeightPoint[]>;
}
