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
| **Google Gemini API key** | Free tier (Flash ≈ 20 requests/day, Flash-Lite ≈ 500/day) | Food estimates and coaching. Optional: without it, log food manually. |
| **Garmin Personal API key** | Free | Cardio, recovery, calories burned |
| **Hevy Pro + API key** | Hevy subscription | Gym stats (optional) |
| **Node.js 22.13 or newer** on your Mac | Free | Expo SDK 58 requires it (`node -v` to check) |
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

**AI model (Settings → AI model in the app):** *Flash* is more accurate but has a small free daily limit; when it runs out,
FitTrack switches to *Flash-Lite* automatically until the quota resets at midnight US Pacific (evening in Australia).
Pick *Flash-Lite* to always use the model with the bigger free limit. Free-tier limits are set by Google, change without
notice, and are shown for your project at [aistudio.google.com](https://aistudio.google.com) (rate limits page).

### 2. App

```bash
cd mobile
cp .env.example .env.local
npm install --legacy-peer-deps
```

In `.env.local`:
- `EXPO_PUBLIC_API_URL`: your Mac's Wi-Fi IP (System Settings → Wi-Fi → Details), e.g. `http://192.168.1.50:8787`
- `EXPO_PUBLIC_APP_TOKEN`: the same value as `APP_TOKEN` in `server/.env`
- `APP_ID`: something unique to you, e.g. `com.yourname.fittrack`. Apple rejects `com.example` IDs.
- `USE_HEALTHKIT`: leave at `0`. Apple Health on iPhone needs the paid Apple Developer Program ($99/year), so it's off by default and Garmin supplies weight and calories burned instead. If you ever pay for the program, set it to `1` and rebuild.

The health libraries are native code, so the app **does not run in Expo Go**. You need a development build:

- **iPhone:** in Xcode → Settings → Accounts, add your Apple Account (free). Plug in the phone, then `npx expo run:ios --device` and pick your "Personal Team" when asked. On the phone, turn on Developer Mode (Settings → Privacy & Security) and trust your developer certificate (Settings → General → VPN & Device Management). Free builds expire after 7 days; run the same command again to refresh.
- **Android:** turn on USB debugging, then `npx expo run:android --device`.
- **Cloud builds** (`eas build`) for iPhone need the paid program, so use the local command above.

Keep the phone on the same Wi-Fi as your Mac, with the server running.

### 3. Phone and accounts

1. **Weigh-ins:** use a Garmin scale, or log your weight in the Garmin Connect app. FitTrack reads it from Garmin. (On Android, or iPhone with `USE_HEALTHKIT=1`, it also reads Health Connect / Apple Health: Settings → Connect.)
2. **FitTrack → Settings → Edit goals**: set your goal, target weight, protein, gym and cardio targets.
3. **Settings → Connections** should show ✓ for Garmin and Hevy.
4. Weigh yourself a few times a week and log food daily. Real maintenance kicks in after about 10 logged days, and the coach gets more specific as data builds up.

## How the numbers work

- **Calories burned** come from Garmin's daily summary (resting + active) when `GARMIN_API_KEY` is set, otherwise from Apple Health / Health Connect.
- **Weight** comes from Apple Health / Health Connect when available, otherwise from Garmin.
- **Maintenance** switches from the watch's number to `average intake − weight trend × 7,700 kcal/kg` after 10 logged days and 4 weigh-ins.
- **Hard sets** = every set except warm-ups. A muscle gets 1 set when it's the exercise's primary muscle and 0.5 when secondary.
- **Estimated 1RM** = weight × (1 + reps/30) on sets of 12 reps or fewer; trend = best in the last 2 weeks vs 4–6 weeks ago.
- **Cardio pace trend** = last 4 weeks vs the 4 before. **Load ramp** = cardio time in the last 7 days ÷ weekly average of the 4 weeks before.
- Garmin and Hevy responses are cached on the server for 5 minutes.

## Notes

- `APP_TOKEN` ships inside the app bundle. That's fine for your own build, but not for a public release, which would need real user accounts. Garmin's Personal API is also only for your own data. Sharing the app with other people would need Garmin's business program.
- The Garmin Personal API launched in October 2026. Its docs don't show the token response format, so the client accepts the common spellings. If Garmin fails on first use, check the server log.
- `react-native-health-connect` is pinned to 5.x because 6.x needs React Native 0.89 and Expo SDK 58 ships 0.88. That's also why install needs `--legacy-peer-deps`.

## Ideas for later

- Easy/hard (80/20) split for runs using heart-rate zones
- CSS test tracking for swimmers; RPE and PRs from Hevy
- Barcode scanning; weekly coaching sent as a notification
