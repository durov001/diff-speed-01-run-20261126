# Diff Speed — Exact Myers, Fast

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/durov001/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/durov001/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

An exact, fast drop-in for makefun-diff 1.0.0: for every case's `{ old, new }`
it returns byte-for-byte the patch makefun-diff returns, computed by Myers's
greedy search with the vendor's own tie-break (deletion wins ties, no edge
pruning, strict end guards), over lines interned to integer ids.

## How it works

- `solve.js` — `run(input)` tokenizes both texts into lines, interns them
  with one map, trims the common prefix and suffix, runs Myers's search with
  a V-array snapshot per edit distance, backtracks by re-applying the
  vendor's parent-choice rule to the snapshots (so the script is the
  reference's script, not merely a shortest one), and formats the patch
  exactly as the reference does (context 3, runs merged within 6 kept lines,
  `%` after a line with no trailing newline).
- `main.ts` — the driver the harness runs: reads every case from
  `/input/cases.json`, answers each with `run`, writes `/output/answers.json`.

## Verification

- Exhaustive small cases (2 symbols, lengths 0–7; 3 symbols, lengths 0–5),
  the consultants' adversarial fixtures, and 200+ freshly drawn sets
  (800+ cases) — all byte-identical to the vendor oracle. See
  `work/verification.md` in the build workspace (not shipped).

## Running it

```sh
MAKEFUN_INPUT_DIR=./practice/input MAKEFUN_OUTPUT_DIR=./out node main.ts
```

Node 22.18+ (the grader runs Node 22.23.4). No dependencies, no network,
no clock, no environment reads: two runs on one input write the same bytes.
