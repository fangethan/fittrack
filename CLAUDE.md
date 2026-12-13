# FitTrack

Personal fitness app: Expo app in `mobile/` (see `mobile/AGENTS.md`), Hono server in `server/` that runs on the owner's Mac and is reached over Tailscale. Single user. The repository is public.

## Rules

- **Never commit secrets or personal data.** Keys and tokens live only in git-ignored `server/.env` and `mobile/.env.local`. The Tailscale address, `server/data/` (backups, logs) and workout exports stay out of git.
- **No paid services.** Prefer free tiers and free tools; if only a paid route exists, say so instead of adding it.
- **Changes land through pull requests.** `main` is protected: work on a `feature/…` or `fix/…` branch, open a PR, and merge only when CI (`server`, `mobile`, `claude-review`) passes and review comments are resolved.
- **Tests stay offline.** Gemini, Hevy, Garmin and Open Food Facts are faked in tests; no secrets in CI.
- **Pure logic gets tests.** App logic without React (e.g. `mobile/src/lib/barcode.ts`) is tested from `server/test/*.test.mts`.

## Code standards

The same bar applies to code written in a local session and to the Claude review on every PR. In order of priority:

1. **Simplicity first.** The smallest change that does the job. No speculative options, layers or abstractions for one caller.
2. **Reuse before writing.** Search for an existing function, component, hook or helper first, and extend it rather than adding a near-copy. No new dependency when the code or an installed package already covers it.
3. **Secure.** Validate input at server routes, keep auth on every route, never log or return secrets.
4. **Efficient.** No repeated network or SQLite calls in loops, no needless re-renders or work on every render.
5. **Tested.** New pure logic gets tests; remove code and tests that nothing uses.

## Review flow

1. Locally: write the change, run the checks below, review the diff against the code standards above (e.g. `/code-review`), fix what it finds, then open the PR.
2. On the PR: the `claude-review` workflow reviews it again against the same standards as an external second pass. It fixes its own clear, small findings in one commit starting with `Claude fix:` and leaves anything needing a decision as a comment.
3. The owner decides when to merge.

## Checks

```bash
cd server && npm run typecheck && npm test
cd mobile && npx tsc --noEmit --noUnusedLocals && npx expo lint
```
