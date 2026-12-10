# FitTrack

Personal fitness app: Expo app in `mobile/` (see `mobile/AGENTS.md`), Hono server in `server/` that runs on the owner's Mac and is reached over Tailscale. Single user. The repository is public.

## Rules

- **Never commit secrets or personal data.** Keys and tokens live only in git-ignored `server/.env` and `mobile/.env.local`. The Tailscale address, `server/data/` (backups, logs) and workout exports stay out of git.
- **No paid services.** Prefer free tiers and free tools; if only a paid route exists, say so instead of adding it.
- **Changes land through pull requests.** `main` is protected: work on a `feature/…` or `fix/…` branch, open a PR, and merge only when CI (`server`, `mobile`, `claude-review`) passes and review comments are resolved.
- **Tests stay offline.** Gemini, Hevy, Garmin and Open Food Facts are faked in tests; no secrets in CI.
- **Pure logic gets tests.** App logic without React (e.g. `mobile/src/lib/barcode.ts`) is tested from `server/test/*.test.mts`.

## Checks

```bash
cd server && npm run typecheck && npm test
cd mobile && npx tsc --noEmit --noUnusedLocals && npx expo lint
```
