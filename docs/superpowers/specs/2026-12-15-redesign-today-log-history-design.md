# Redesign: Today, Log and History

Mockups: the "FitTrack redesign" canvas (private Claude artifact). Approved by the owner on 15 Dec 2026 ("do the new one ... alongside dark").

## Why
Today stacks about a dozen cards, so the one thing you want at a glance (how much is left to eat, and protein) is buried. Log hides its quickest ways in behind a four-way switch. History shows every chart at once.

## Goals
- **Today:** one hero card with an energy ring and a protein ring inside it, "kcal left" in the middle, a one-line next step under it, then four tiles (workout, steps, weight, recovery) and today's meals. Focus, Last 7 days and Body stay below.
- **Log:** three big buttons (Photo, Barcode, My foods), a "describe it" box always visible, today's meals underneath.
- **History:** pick one metric (Calories, Weight, Protein) and a range; one chart at a time.
- Dark mode works as today (colours come from `useTheme`).

## Non-goals
- No new colours, fonts or dependencies; the existing UI kit (`src/lib/ui.tsx`) is reused.
- Training and Coach tabs are unchanged. The app icon is a separate piece of work.

## Approaches
1. **Restyle the existing screens with the existing kit (picked).** Smallest change: rearrange cards, reuse `ProgressRing`, `Card`, `CalorieChart`.
2. New component library or design tokens: more code for one user, against "simplicity first".
3. Only restyle (colours/spacing) without changing layout: does not fix the clutter.

## What moves
- Today drops: the Log a meal/Body buttons (Meals has "+ Add", the weight tile opens Body), the workouts, recovery, steps and body weight cards (now tiles; the workout tile opens the day), the separate "real maintenance" card (folded into Last 7 days' note), and Trophies (moved to the bottom of History).
- Log drops the Photo/Describe/My foods/Manual switch; "Choose from library" and "Enter manually" become small links.
- History drops the separate weight card (it's the Weight metric now).

## Left to the builder
Exact spacing and copy; the tip's wording (pure function, tested).
