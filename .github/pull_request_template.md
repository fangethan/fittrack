## What changed and why

<!-- One or two sentences. Link the spec or plan if there is one. -->

## How it was tested

<!-- Commands run, what was checked on the phone. -->

## Before merging

- [ ] CI passes (`server` and `mobile`)
- [ ] No secrets in the diff: no keys, tokens, Tailscale address or personal data. `.env`, `.env.local` and `server/data/` stay out of git
- [ ] Security reviewed: input validation, auth on new routes, no new network calls to unknown hosts, dependencies from trusted sources
- [ ] Code quality reviewed: clear names, no dead code, no duplication, tests for new logic, matches existing patterns
- [ ] Review findings fixed or answered, all conversations resolved
- [ ] Docs updated (README, `docs/`) if behaviour or setup changed
