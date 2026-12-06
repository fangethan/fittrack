// Muscle groups for exercises that come from a Hevy CSV export (the export has names, not Hevy's muscle data).
// Uses Hevy's own group names so imported and API workouts are counted the same way.

export type MuscleGuess = { primary: string; secondary: string[] };

// First match wins, so specific names come before generic ones ("leg curl" before "curl", "calf raise" before "raise").
const RULES: [RegExp, string, string[]][] = [
  [/treadmill|running|\brun\b|cycling|\bbike\b|elliptical|stair|rowing machine|jump rope|ski erg/, 'cardio', []],
  [/\bhops?\b|box jump|broad jump|jump squat|plyo/, 'quadriceps', ['glutes', 'calves']],
  [/hip abduct|abductor/, 'abductors', ['glutes']],
  [/hip adduct|adductor/, 'adductors', []],
  [/calf|calves/, 'calves', []],
  [/romanian|\brdl\b|stiff[- ]leg/, 'hamstrings', ['glutes', 'lower_back']],
  [/leg curl|hamstring|nordic|good morning/, 'hamstrings', ['glutes']],
  [/deadlift/, 'glutes', ['hamstrings', 'lower_back', 'quadriceps']],
  [/hip thrust|glute/, 'glutes', ['hamstrings']],
  [/leg extension/, 'quadriceps', []],
  [/squat|leg press|lunge|step[- ]up|hack|pistol/, 'quadriceps', ['glutes']],
  [/back extension|hyperextension|superman/, 'lower_back', ['glutes', 'hamstrings']],
  [/shrug/, 'traps', []],
  [/face pull/, 'shoulders', ['upper_back']],
  [/lateral raise|front raise|rear delt|reverse fl(y|ies)|upright row/, 'shoulders', []],
  [/overhead press|shoulder press|military|arnold|\bohp\b|push press/, 'shoulders', ['triceps']],
  [/pull[- ]?up|chin[- ]?up|pulldown|pull down|pullover|muscle up/, 'lats', ['biceps']],
  [/\brows?\b|\browing\b/, 'upper_back', ['lats', 'biceps']],
  [/wrist (curl|extension)|forearm|farmer/, 'forearms', []],
  [/tricep|skull ?crusher|pushdown|push down|close grip bench|kickback/, 'triceps', []],
  [/\bdips?\b/, 'triceps', ['chest', 'shoulders']],
  [/bench press|chest press|push[- ]?up|press up|floor press/, 'chest', ['triceps', 'shoulders']],
  [/fly|flye|pec deck|crossover/, 'chest', ['shoulders']],
  [/curl/, 'biceps', ['forearms']],
  [/crunch|sit[- ]?up|plank|leg raise|knee raise|\babs?\b|russian twist|ab wheel|rollout|hollow|v[- ]up|wood ?chop|oblique|pallof|twist/, 'abdominals', []],
  [/neck/, 'neck', []],
];

export function guessMuscles(exerciseTitle: string): MuscleGuess {
  const t = exerciseTitle.toLowerCase();
  for (const [re, primary, secondary] of RULES) if (re.test(t)) return { primary, secondary };
  return { primary: 'other', secondary: [] };
}
