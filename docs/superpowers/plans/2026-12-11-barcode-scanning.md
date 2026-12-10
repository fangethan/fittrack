# Barcode Scanning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scan a packaged food's barcode on the Log tab and get a meal draft from its Open Food Facts label, saved to My foods.

**Architecture:** Pure label logic lives in `mobile/src/lib/barcode.ts`, tested from the server test runner. A scanner modal (`expo-camera`) returns a code. `log.tsx` resolves the code to a saved food: a cached saved food first, otherwise the Open Food Facts lookup. The result opens in the existing MealEditor.

**Tech Stack:** Expo SDK 58, expo-camera `CameraView`, expo-sqlite, tsx tests.

**Spec:** `docs/superpowers/specs/2026-12-11-barcode-scanning-design.md`

## Global Constraints
- No paid services. Open Food Facts product API v2, with no key.
- User-Agent: `FitTrack/0.1 (personal calorie tracker)`. Lookup timeout: 8 s.
- Accepted barcode types: `ean13`, `ean8`, `upc_a`, `upc_e`. The code must be 8–14 digits.
- Default amount: one pack via `packGrams`, or 100 g when there's no pack size.
- Changes land through a pull request from `feature/barcode-scanning`. CI (`server`, `mobile`) must pass.

## Review Focus
- Label in kJ only (`energy_100g`, no `energy-kcal_100g`): convert at 4.184 kJ per kcal. Tested in Task 1.
- Contradictory label (kcal far from macros) or missing macros: treated as not found, never logged with bad numbers. Tested in Task 1.
- Pack quantity like "6 x 150 g" or "1.25 L": the first matching amount is used (150 g, 1250 g). Tested in Task 1.
- The scanner fires several times for one barcode: only one lookup runs. Handled in Task 2 with a ref lock.
- A saved food that was later deleted: the cache misses, so the app looks the code up again. Handled in Task 3.

---

### Task 1: Label logic (`barcode.ts`)

**Files:** Create `mobile/src/lib/barcode.ts`. Test: `server/test/barcode.test.mts`.

**Interfaces (produces):**
- `type Label = { code; name; brand; quantity: string | null; kcal_100g; protein_100g; carbs_100g; fat_100g }`
- `isBarcode(code: string): boolean` (8–14 digits)
- `productUrl(code: string): string` returns `https://world.openfoodfacts.org/api/v2/product/<code>.json?fields=code,product_name,brands,quantity,nutriments`
- `parseProduct(json: unknown): Label | null` (OFF `{status:1, product}`; checks the same as the server's `toLabel`)
- `packGrams(quantity: string | null): number | null` (same as the server's)
- `labelToItem(l: Label): MealItem` (name "Brand Product", portion `1 pack (150 g)` or `100 g`)
- `lookupBarcode(code: string, fetcher?: typeof fetch): Promise<Label | null>` (8 s abort; null on 404 or `status 0`; throws `LookupError` on network failure)

- [ ] Tests:
  - a kcal label parses;
  - a kJ-only label converts;
  - a contradictory label, missing fat, or `status 0` returns null;
  - `packGrams` gives 150, 150 and 1250 for "150 g", "6 x 150 g" and "1.25 L", and null for "175mg";
  - `labelToItem` with a 150 g pack and 120 kcal/100 g gives 180 kcal and portion "1 pack (150 g)";
  - with no quantity it gives 100 g;
  - `isBarcode` is true for "9300601234567" and false for "abc" and "123";
  - `lookupBarcode` with a fake fetcher: 404 gives null, and a thrown error gives `LookupError`.
- [ ] Run `cd server && npx tsx test/barcode.test.mts`. Expect failures (module missing). Implement, then expect all ok.

### Task 2: Scanner modal

**Files:** Create `mobile/src/components/BarcodeScanner.tsx`. Modify `mobile/package.json` (`npx expo install expo-camera`) and `mobile/app.json` (expo-camera plugin with a `cameraPermission` message).

**Interfaces:** `BarcodeScanner({ visible, onClose, onScanned: (code: string) => void })`. It uses `useCameraPermissions`. A `useRef` lock lets only the first valid `isBarcode` scan call `onScanned` each time the modal opens.

- [ ] Typecheck and lint pass (`npx tsc --noEmit --noUnusedLocals`, `npx expo lint`).

### Task 3: Wire into the Log tab

**Files:** Modify `mobile/src/app/(tabs)/log.tsx`. Add `mobile/src/lib/barcodeFoods.ts` with `foodForBarcode(db, code): Promise<SavedFood | null>`, which reads the KV map `barcodes` and checks the food still exists. Also add `rememberBarcode(db, code, foodId)`.

- [ ] Add a "Scan barcode" button in Photo mode, below the photo buttons. On scan:
  1. Use the cached food if there is one.
  2. Otherwise call `lookupBarcode`, then `labelToItem`, then `saveFood` and `rememberBarcode`, and get the food back.
  3. Set the draft with `foodToItem(food, 1)` and `saved_food_id`.
  - Not found: an Alert with Take photo, Describe and Cancel.
  - `LookupError`: an Alert saying the lookup failed (check the internet), with Try again and Cancel.
- [ ] Typecheck, lint and server tests pass.

### Task 4: PR workflow docs, PR, review, install

**Files:** Create `.github/pull_request_template.md` (checklist: CI green, no secrets or vulnerabilities, code quality reviewed). Modify `README.md` (a "How changes land" section) and `docs/infrastructure.md`.

- [ ] Commit, push the branch, open the PR. Run the code review (security plus quality) and post the findings on the PR. Fix them and wait for CI to pass.
- [ ] Reinstall on the phone (native module added). Ask the user to approve the merge.
