# FitTrack

A personal calorie, training and coaching app for iPhone and Android.

- **Garmin, direct:** runs, swims and rides with pace, heart rate, SWOLF and training load; daily calories burned; resting heart rate, HRV, sleep and VO₂ max. Uses Garmin's free [Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/).
- **Hevy:** gym workouts: volume, hard sets per muscle group, estimated 1-rep-max trends.
- **Food:** log by photo, by describing it ("2 eggs and toast, my protein shake"), from your saved foods, or by typing the numbers in yourself. Every item can be corrected, and any item can be saved (☆) for reuse by name.
- **History:** calories eaten vs burned by week, month, 6 months or year, plus weight; open any past day to see, fix or add meals.
- **Deficit/surplus:** 7-day average against your goal, with maintenance calculated from your weight trend once there's enough data.
- **Goals:** body weight, protein, gym (focus, sessions, lift targets), cardio (weekly distance, race goals), plus free-text notes like injuries.
- **AI coach:** reviews everything against your goals; says what's on track, what to do this week, and how to adjust goals that aren't realistic.
- **kg or lb** (and km or miles).

What each number means and why it's shown: [docs/metrics.md](docs/metrics.md).

```
mobile/   Expo (React Native) app: SDK 58, Expo Router, expo-sqlite (meals, saved foods, goals stay on the phone)
server/   Hono API that holds your API keys and calls Google Gemini, Garmin and Hevy
```

## Setup checklist

### Accounts and keys

| Need | Cost | Why |
|---|---|---|
| **Free Apple Account** (iPhone) | Free | Signs the app onto your own iPhone. The app stops opening after **7 days**; plug in and rebuild to refresh it. |
| **Google Gemini API key** | Free tier (Flash: 20 requests/day; Flash-Lite: much more) | Food estimates and coaching. Optional: without it, log food manually. |
| **Garmin Personal API key** | Free | Cardio, recovery, calories burned |
| **Hevy Pro + API key** | Hevy subscription | Gym stats (optional) |
| **Node.js 22.13 or newer** on your Mac | Free | Expo SDK 58 requires it (`node -v` to check) |
| **Tailscale** on your Mac and phone | Free | Reach the server on your Mac from anywhere, not just home Wi-Fi |
| **Xcode** (iPhone) or **Android Studio** (Android) | Free | Building the app onto your phone |

### 1. Server

```bash
cd server
cp .env.example .env
npm install
npm run dev
```

Fill in `.env`:

| Key | Where to get it |
|---|---|
| `GEMINI_API_KEY` | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → Create API key (free tier). |
| `APP_TOKEN` | Make one up: `openssl rand -hex 32` |
| `GARMIN_API_KEY` | Garmin Connect **website** → Settings → [Personal API Key](https://connect.garmin.com/app/settings/personalApiToken) → Create Key. Shown once; it expires after the period you pick (max 1 year). |
| `HEVY_API_KEY` | [developers.hevy.com/api-key](https://developers.hevy.com/api-key) |

**AI model (Settings → AI model in the app):** *Flash* is more accurate but the free tier allows only 20 requests a day,
and free requests are served last, so Flash is often busy. FitTrack waits up to 15 s (25 s for photos) and then lets
*Flash-Lite* answer; once the daily limit is used up it skips Flash until midnight US Pacific (evening in Australia).
Pick *Flash-Lite* for fast answers every time. Limits are set by Google and change without notice; your project's
current limits are on [aistudio.google.com](https://aistudio.google.com) (rate limits page).

### 2. App

```bash
cd mobile
cp .env.example .env.local
npm install --legacy-peer-deps
```

In `.env.local`:
- `EXPO_PUBLIC_API_URL`: where the phone finds the server. Use your Mac's Tailscale HTTPS address (step 3), e.g. `https://your-mac.tailXXXX.ts.net`. For home Wi-Fi only, `http://Your-Mac-Name.local:8787` also works if you set `HOST=0.0.0.0` in `server/.env`.
- `EXPO_PUBLIC_APP_TOKEN`: the same value as `APP_TOKEN` in `server/.env`
- `APP_ID`: something unique to you, e.g. `com.yourname.fittrack`. Apple rejects `com.example` IDs.
- `USE_HEALTHKIT`: leave at `0`. Apple Health on iPhone needs the paid Apple Developer Program ($99/year), so it's off by default and Garmin supplies weight and calories burned instead. If you ever pay for the program, set it to `1` and rebuild.

Values in `.env.local` are built into the app, so rebuild after changing them.

The health libraries are native code, so the app **does not run in Expo Go**. You need a development build:

- **iPhone:** in Xcode → Settings → Accounts, add your Apple Account (free). Plug in and unlock the phone, then `npx expo run:ios --device --configuration Release` and pick your "Personal Team" when asked. A Release build has the app code built in, so it runs without your Mac's dev server; only the API server needs to be running. On the phone, turn on Developer Mode (Settings → Privacy & Security) and trust your developer certificate (Settings → General → VPN & Device Management). Free builds expire after 7 days; run the same command again to refresh.
- **Android:** turn on USB debugging, then `npx expo run:android --device`.
- **Cloud builds** (`eas build`) for iPhone need the paid program, so use the local command above.

### 3. Use it away from home (Tailscale)

The server runs on your Mac, so the phone needs a private route to it:

1. Install Tailscale on the Mac (`brew install --cask tailscale-app`) and on the iPhone (App Store). Sign in to the same account on both.
2. In the [Tailscale admin console → DNS](https://login.tailscale.com/admin/dns), turn on **HTTPS Certificates**. iOS blocks plain `http://` to most addresses, so the app needs HTTPS.
3. On the Mac, serve the API over HTTPS to your own devices only:
   ```bash
   /Applications/Tailscale.app/Contents/MacOS/Tailscale serve --bg 8787
   ```
   It prints your address, e.g. `https://your-mac.tailXXXX.ts.net`. Put that in `EXPO_PUBLIC_API_URL` and rebuild. The setting survives restarts.
4. Run the server in the background: `server/scripts/service.sh install`. It starts when you log in, restarts if it crashes, and keeps the Mac awake while it's plugged in (on battery, or with the lid closed, macOS may still sleep). If the app can't reach the server it says so within 5 seconds and shows what's saved on the phone.

### Day to day

- **The server runs in the background** (see setup step 4). `server/scripts/service.sh status | restart | logs | uninstall`. Restart it after pulling server changes. For development, uninstall it and use `npm run dev` instead (both use port 8787).
- **Is it up?** `curl localhost:8787/health` shows the commit it's running and its uptime.
- **Logs:** `tail -f server/data/logs/$(date +%F).jsonl`: one line per request and per AI call (which model, how long, ok/busy/timeout/quota). Kept 14 days.
- **Backups:** the app sends a copy of all its data once a day when it syncs; `server/data/backups/` keeps the last 30 days. Restore from Settings → Backups. `server/data/` is git-ignored: keep it in Time Machine for a second copy.
- **Reinstall the app** every 7 days (free signing; FitTrack doesn't use any paid service), or after app code changes: plug in and unlock the phone, then from `mobile/` run `npx expo run:ios --device --configuration Release`. Server-only changes apply without a reinstall.

### 4. Phone and accounts

1. **Weigh-ins:** use a Garmin scale, or log your weight in the Garmin Connect app. FitTrack reads it from Garmin. (On Android, or iPhone with `USE_HEALTHKIT=1`, it also reads Health Connect / Apple Health: Settings → Connect.)
2. **FitTrack → Settings → Edit goals**: set your goal, target weight, protein, gym and cardio targets.
3. **Settings → Connections** should show ✓ for Garmin and Hevy.
4. Weigh yourself a few times a week and log food daily. Real maintenance kicks in after about 10 logged days, and the coach gets more specific as data builds up.

## How changes land

`main` is protected: nothing is pushed to it directly, not even by the owner.

1. Work happens on a branch named for the change, e.g. `feature/barcode-scanning` or `fix/photo-timeout`.
2. Push the branch and open a pull request. The template has the checklist.
3. Checks that must pass before merging:
   - **CI** (`server`: typecheck and tests; `mobile`: typecheck and lint). Required by branch protection.
   - **Claude review** (`.github/workflows/claude-review.yml`): an external second pass on every pull request, against the same "Code standards" in `CLAUDE.md` that local work follows: security, correctness, simplicity and reuse, efficiency, tests and CI. It posts inline comments and a summary. Clear, small findings it fixes itself in one `Claude fix:` commit, which it then reviews once more without editing; anything that needs a decision stays a comment for the owner. It never merges. It uses the `CLAUDE_CODE_OAUTH_TOKEN` repo secret (your Claude subscription, no API billing). Every review conversation must be resolved before merging (enforced).
   - **Ask Claude:** comment `@claude …` on a pull request to ask a question or have it make a change (`.github/workflows/claude.yml`; only people with write access can trigger it).
   - **GitHub security:** secret scanning with push protection, CodeQL code scanning and Dependabot security alerts run on their own.
4. Merge on GitHub (squash), then delete the branch.

## How the numbers work

- **Calories burned** come from Garmin's daily summary (resting + active) when `GARMIN_API_KEY` is set, otherwise from Apple Health / Health Connect.
- **Weight** comes from Apple Health / Health Connect when available, otherwise from Garmin.
- **Maintenance** switches from the watch's number to `average intake − weight trend × 7,700 kcal/kg` after 10 logged days and 4 weigh-ins.
- **Hard sets** = every set except warm-ups. A muscle gets 1 set when it's the exercise's primary muscle and 0.5 when secondary.
- **Estimated 1RM** = weight × (1 + reps/30) on sets of 12 reps or fewer; trend = best in the last 2 weeks vs 4–6 weeks ago.
- **Cardio pace trend** = last 4 weeks vs the 4 before. **Load ramp** = cardio time in the last 7 days ÷ weekly average of the 4 weeks before.
- **Food estimates:** the AI lists each food with its grams and nutrition per 100 g, and the server does the maths, so changing grams rescales correctly. Mixed dishes are split into parts (rice, meat, egg, oil) that can be adjusted separately. Branded products are looked up in [Open Food Facts](https://world.openfoodfacts.org) and the label values are used when one matches; the notes say so. Calories are never allowed below what the protein, carbs and fat imply.
- Garmin and Hevy responses are cached on the server: 1 minute when the range includes today (so new watch data shows up quickly), 5–30 minutes for past days. Label lookups are cached for a day.

## Notes

- `APP_TOKEN` ships inside the app bundle. That's fine for your own build, but not for a public release, which would need real user accounts. Garmin's Personal API is also only for your own data. Sharing the app with other people would need Garmin's business program.
- The Garmin Personal API launched in October 2026. Its docs don't show the token response format, so the client accepts the common spellings. If Garmin fails on first use, check the server log.
- `react-native-health-connect` is pinned to 5.x because 6.x needs React Native 0.89 and Expo SDK 58 ships 0.88. That's also why install needs `--legacy-peer-deps`.

## Ideas for later

- Re-logging a meal with one tap; a serving-size option for big packs (a scanned jar defaults to the whole jar)
- Effort (RPE) from Hevy, and CSS test tracking for swimmers
- Weekly coaching sent as a notification
