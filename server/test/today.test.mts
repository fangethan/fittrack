import { nextStep } from '../../mobile/src/lib/energy.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

assert(nextStep({ meals: 0, remaining: 2300, proteinLeft: 160 }) === 'Nothing logged yet. Start with a meal that has some protein.', 'no meals yet');
assert(nextStep({ meals: 2, remaining: 660, proteinLeft: 48 }) === 'Aim for about 50 g protein in your last 660 kcal.', 'protein left, rounded to 5 g');
assert(nextStep({ meals: 3, remaining: 400, proteinLeft: 5 }) === '400 kcal left and your protein is done.', 'protein done');
assert(nextStep({ meals: 3, remaining: -250, proteinLeft: 30 }) === "250 kcal over today's target.", 'over target');
assert(nextStep({ meals: 3, remaining: 30, proteinLeft: 0 }) === 'Right on target for today.', 'within 50 kcal');
assert(nextStep({ meals: 2, remaining: null, proteinLeft: null }) === null, 'no target: no tip');
