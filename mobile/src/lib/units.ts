export type Units = 'kg' | 'lb';

const LB_PER_KG = 2.20462;

export const toDisplay = (kg: number, u: Units) => (u === 'kg' ? kg : kg * LB_PER_KG);
export const fromDisplay = (v: number, u: Units) => (u === 'kg' ? v : v / LB_PER_KG);

/** "82.4 kg" / "181.7 lb" */
export const fmtWeight = (kg: number, u: Units, digits = 1) => `${toDisplay(kg, u).toFixed(digits)} ${u}`;
/** Whole numbers for lifting volume and 1RMs: "1,240 kg" */
export const fmtLoad = (kg: number, u: Units) => `${Math.round(toDisplay(kg, u)).toLocaleString()} ${u}`;
/** Round a lift to the nearest 0.5 kg / 1 lb. */
export const fmtLift = (kg: number, u: Units) => {
  const v = toDisplay(kg, u);
  const step = u === 'kg' ? 0.5 : 1;
  return `${(Math.round(v / step) * step).toString()} ${u}`;
};

export const fmtDuration = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

/** Running pace from sec/km; shown per mile when using lb (imperial). */
export const fmtRunPace = (secPerKm: number, u: Units) =>
  u === 'kg' ? `${fmtDuration(secPerKm)} /km` : `${fmtDuration(secPerKm * 1.60934)} /mi`;

export const fmtDistance = (m: number, u: Units) =>
  u === 'kg' ? `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1)} km` : `${(m / 1609.34).toFixed(m >= 16_000 ? 0 : 1)} mi`;
