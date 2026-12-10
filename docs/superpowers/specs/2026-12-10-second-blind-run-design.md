# Design: second blind-author run (format test, round 2)

Date: 2026-12-10 · Branch: `docs/format-test-2` · Follows: `docs/FORMAT-TEST.md` (round 1, 2026-12-09)

## Intent

Check whether round 1's fixes worked. With the author guide (`docs/LEVELS.md`) and `npm run check-level` available, does a new outsider get stuck less, and does the story still need rewriting after the first play-through? The answer also decides whether letting a level override a reused fight's text is still the biggest need.

## Method (same as round 1 unless noted)

- **Author:** a fresh agent with no project context and no access to the source. It may not ask questions, so it guesses and logs each problem with a severity: blocked, guessed or friction.
- **Kit:** copies of the current `README.md`, `docs/ARCHITECTURE.md` and `docs/LEVELS.md`, plus all three files in `content/levels/`. Round 1's kit had no guide and only two levels.
- **New in this round:** the author may run exactly one command from the repo folder: `npm run check-level -- <its own file>`. Anything else in the repo stays off-limits, including reading source and running other commands.
- **Brief:** a new level as JSON. The story is the author's choice, but it **must use the printer** (`sceneId: "printer"`). The other requirements are as in round 1: a non-fight phase with several actions, at least one with a skill check; a branch; and at least one fight phase. An intro is encouraged.
- **Observation round:** once the file passes, I play it in the game and send back only what is visible on screen, as in round 1. The author may then revise once.
- **Triage:** I sort the findings into "small, fix now" and "big, record" with the same rule as round 1, and the user approves before any fix.

## What we compare with round 1

- Log entries per severity (round 1: 1 blocked, 14 guessed, 9 friction).
- Whether the story had to be rewritten after play.
- Checker rounds needed. This time the author's own `check-level` runs count, as the author logs them.

## Deliverables

- A "第二轮" section in `docs/FORMAT-TEST.md` covering method changes, the comparison, triage, fixes and verdict. It also updates `docs/ROADMAP.md`'s "后续".
- The new level as a link-only file (`"listed": false`) if it plays to all endings. Same rule as round 1: I change only what the format requires and what the checker flags, and list each change.
- Small fixes approved at triage, each with a test.

## Non-goals

- Fight-text overrides or other "big" gaps. They are recorded, not built, unless the user moves one at triage.
- Shipping the level in the picker.

## Calls made

- The printer-only rule is there to give the three-lane fights and `labels` their first outside test. The cost is a less direct comparison with round 1.
- The author running `check-level` itself is how a real outsider would work. It means checker rounds are counted from the author's own log.
