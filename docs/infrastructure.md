# Infrastructure, CI/CD and observability

A review of how FitTrack is built, shipped and run today (December 2026), with recommended changes in priority order. FitTrack is a single-user app: the advice is sized for one person, not a team, and avoids paid services where a free one does the job.

## How it runs today

| Piece | Today | Risk |
|---|---|---|
| Data | All meals, weights and settings live in SQLite on the iPhone. The server keeps nothing. | **High.** Lose or reset the phone, or delete the app, and all history is gone. No backup. |
| Server | Hono on the MacBook, started by hand in a terminal (`npm run dev`, which is `tsx watch`). Now a `launchd` service (see 4). | Medium. Down whenever the Mac sleeps, restarts or the terminal closes. |
| Remote access | Tailscale Serve (HTTPS) to 127.0.0.1:8787. Bearer token on `/v1/*`. | Low. Good setup: nothing exposed to the internet. |
| Secrets | `server/.env` (git-ignored, chmod 600) and `mobile/.env.local`. | Low. Note `EXPO_PUBLIC_APP_TOKEN` is bundled into the app binary, which is fine while the server is only reachable over Tailscale. |
| iPhone build | `expo run:ios --configuration Release` from Xcode with a free Personal Team. | Medium. The app stops opening every 7 days until rebuilt with the phone plugged in. |
| CI | None until now. Tests, typecheck and lint run only when remembered. | Medium. The repo is public and changes land straight on `main`. |
| Observability | `console.log`/`console.error` in the terminal, lost when it closes. No request log, no error tracking, no record of AI latency or which model answered. | Medium. "Why was it slow?" and "Did Flash run?" can only be answered by re-running. |
| Tooling | Local CocoaPods is 1.11.3; the project needs 1.16+ (`visionos` podspec field). | Blocks native rebuilds on this Mac today. |

## Recommendations

### 1. Back up the phone's data (done)
The biggest real risk is losing history, not downtime.
- After a sync, at most once a day, the app sends a copy of every table to `POST /v1/backup`. The server keeps `server/data/backups/fittrack-YYYY-MM-DD.json` (git-ignored, readable only by you), the newest 30.
- Settings → Backups shows the last copy and has **Back up now** and **Restore…** (pick a day; replaces the phone's data in one transaction).
- A phone with no meals, foods, measurements or workouts never sends a copy, so a fresh install can't overwrite a good one.
- Optional: have Time Machine or iCloud Drive cover `server/data/`, so the backup has a second copy off the Mac.

### 2. CI on every push (done in this change)
`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests:
- server: typecheck and all 13 test files (they are fully offline, so no secrets are stored in GitHub);
- mobile: `tsc --noUnusedLocals` and `expo lint`.

Next steps, in order:
- Turn on branch protection for `main` requiring CI to pass, and work on branches with pull requests.
- Turn on Dependabot (security updates only, to avoid Expo version churn) and GitHub secret scanning with push protection, which is free on public repos and guards against committing `.env` by mistake.
- Add `npx expo-doctor` to the mobile job once it runs clean.

### 3. The 7-day app expiry (decided: stay free)
FitTrack stays on the free Personal Team: no Apple Developer Program, EAS paid plans or other paid services. The cost is a cable reinstall every 7 days (`npx expo run:ios --device --configuration Release` from `mobile/`). Server-only changes need no reinstall. CocoaPods is upgraded (done).

### 4. Keep the server running without a terminal (done)
- `server/scripts/service.sh install` sets up a `launchd` agent (`com.fittrack.server`) that runs `npm start` with `RunAtLoad` and `KeepAlive`: it starts at login and restarts within about 10 s of a crash. Console output goes to `server/data/service.log`.
- While it runs, the server holds `caffeinate -s` so the Mac doesn't sleep on power, without changing system settings. On battery or with the lid closed macOS may still sleep.
- `GET /health` (no token) reports `ok`, the git commit running and uptime. (Done.)
- Later, if the Mac being off is a pain: move the server to a small always-on box (a Raspberry Pi at home on Tailscale, or Fly.io with Tailscale). The server is stateless apart from backups, so this is a small move.

### 5. Observability sized for one person
- **Logs (done):** one JSON line per request (method, path, status, ms) and per AI call (model, effort, ms, outcome: ok, busy, timeout, quota) in `server/data/logs/YYYY-MM-DD.jsonl`, kept 14 days. No bodies, queries or tokens are logged. Read the latest with `tail -f server/data/logs/$(date +%F).jsonl`.
- **AI usage counter (done):** Flash and Flash-Lite calls per Pacific day (when Gemini's quotas reset), failures included because Google counts them. Shown in Settings under AI model as "Today: Flash 7 of 20".
- **Crash reporting in the app:** Sentry's free tier with `@sentry/react-native` (it has an Expo config plugin) catches JS crashes on the phone, which today are invisible. Scrub meal text before sending if you want health data kept off a third party.
- **Uptime ping:** a free monitor (e.g. Healthchecks.io) that `launchd` pings every few minutes, so you get a phone alert when the server is down rather than finding out when logging lunch.

### 6. Smaller tidy-ups
- Pin Node 22 in `server/package.json` `engines` to match `.nvmrc`.
- Run `npm audit --omit=dev` occasionally; the server has only four runtime dependencies, which is good.
- Rotate `APP_TOKEN` if the app binary is ever shared, since it is readable from the bundle.

## Suggested order
Done: CocoaPods, CI, backups, logging, health check, `launchd`, branch protection (pull requests only, CI required, conversations resolved), secret scanning with push protection, CodeQL, Dependabot security alerts. Next, if wanted: a free uptime monitor and crash reporting.
