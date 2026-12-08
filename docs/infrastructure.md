# Infrastructure, CI/CD and observability

A review of how FitTrack is built, shipped and run today (December 2026), with recommended changes in priority order. FitTrack is a single-user app: the advice is sized for one person, not a team, and avoids paid services where a free one does the job.

## How it runs today

| Piece | Today | Risk |
|---|---|---|
| Data | All meals, weights and settings live in SQLite on the iPhone. The server keeps nothing. | **High.** Lose or reset the phone, or delete the app, and all history is gone. No backup. |
| Server | Hono on the MacBook, started by hand in a terminal (`npm run dev`, which is `tsx watch`). | Medium. Down whenever the Mac sleeps, restarts or the terminal closes. |
| Remote access | Tailscale Serve (HTTPS) to 127.0.0.1:8787. Bearer token on `/v1/*`. | Low. Good setup: nothing exposed to the internet. |
| Secrets | `server/.env` (git-ignored, chmod 600) and `mobile/.env.local`. | Low. Note `EXPO_PUBLIC_APP_TOKEN` is bundled into the app binary, which is fine while the server is only reachable over Tailscale. |
| iPhone build | `expo run:ios --configuration Release` from Xcode with a free Personal Team. | Medium. The app stops opening every 7 days until rebuilt with the phone plugged in. |
| CI | None until now. Tests, typecheck and lint run only when remembered. | Medium. The repo is public and changes land straight on `main`. |
| Observability | `console.log`/`console.error` in the terminal, lost when it closes. No request log, no error tracking, no record of AI latency or which model answered. | Medium. "Why was it slow?" and "Did Flash run?" can only be answered by re-running. |
| Tooling | Local CocoaPods is 1.11.3; the project needs 1.16+ (`visionos` podspec field). | Blocks native rebuilds on this Mac today. |

## Recommendations

### 1. Back up the phone's data (do first)
The biggest real risk is losing history, not downtime.
- Add a `POST /v1/backup` endpoint that stores a JSON export of the SQLite tables in `server/data/backups/YYYY-MM-DD.json` (git-ignored), keeping the last 30. The app sends one after each sync, at most once a day.
- Add **Export data** and **Restore from backup** buttons in Settings.
- Optional: have Time Machine or iCloud Drive cover `server/data/`, so the backup has a second copy off the Mac.

### 2. CI on every push (done in this change)
`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests:
- server: typecheck and all 13 test files (they are fully offline, so no secrets are stored in GitHub);
- mobile: `tsc --noUnusedLocals` and `expo lint`.

Next steps, in order:
- Turn on branch protection for `main` requiring CI to pass, and work on branches with pull requests.
- Turn on Dependabot (security updates only, to avoid Expo version churn) and GitHub secret scanning with push protection, which is free on public repos and guards against committing `.env` by mistake.
- Add `npx expo-doctor` to the mobile job once it runs clean.

### 3. Fix the 7-day app expiry (CD for the app)
Choose one:
- **Apple Developer Program ($99/year) + EAS Build and EAS Update.** Builds run in the cloud and install via TestFlight (90-day builds). JS-only changes, which is most of them, ship over the air with `eas update` with no cable or Xcode. This is the real fix.
- **Free:** stay on the Personal Team, but upgrade CocoaPods (`brew install cocoapods` or `gem install cocoapods`) and keep a one-line rebuild script. Still a weekly cable rebuild.

### 4. Keep the server running without a terminal
- Run it with a `launchd` agent (`~/Library/LaunchAgents/com.fittrack.server.plist`) using `npm start` (no watch), `KeepAlive` and `RunAtLoad`. It then starts at login and restarts on crash.
- Stop the Mac sleeping on power (`pmset -c sleep 0`), or accept downtime while the lid is closed.
- Add a `GET /health` (no auth) that reports uptime, version (git SHA), and whether Gemini, Hevy and Garmin are configured. The app already shows "can't reach server"; this lets it say why.
- Later, if the Mac being off is a pain: move the server to a small always-on box (a Raspberry Pi at home on Tailscale, or Fly.io with Tailscale). The server is stateless apart from backups, so this is a small move.

### 5. Observability sized for one person
- **Structured logs:** one JSON line per request (route, status, duration, and for AI calls: model used, fallback reason, label-lookup hits) written to `server/data/logs/` with daily rotation. Use `pino`, which is light and has a pretty-printer for the terminal.
- **AI usage counter:** count Flash and Flash-Lite calls per day and show them in Settings ("Flash 7/20 today"). This answers the recurring "did it use Flash?" question.
- **Crash reporting in the app:** Sentry's free tier with `@sentry/react-native` (it has an Expo config plugin) catches JS crashes on the phone, which today are invisible. Scrub meal text before sending if you want health data kept off a third party.
- **Uptime ping:** a free monitor (e.g. Healthchecks.io) that `launchd` pings every few minutes, so you get a phone alert when the server is down rather than finding out when logging lunch.

### 6. Smaller tidy-ups
- Pin Node 22 in `server/package.json` `engines` to match `.nvmrc`.
- Run `npm audit --omit=dev` occasionally; the server has only four runtime dependencies, which is good.
- Rotate `APP_TOKEN` if the app binary is ever shared, since it is readable from the bundle.

## Suggested order
1. Upgrade CocoaPods (unblocks rebuilds). 2. Push CI and turn on branch protection and secret scanning. 3. Backups. 4. `launchd` and `/health`. 5. Logs and the AI usage counter. 6. Decide on the Apple Developer Program and EAS.
