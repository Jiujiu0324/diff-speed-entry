[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Jiujiu0324/diff-speed-entry/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Jiujiu0324/diff-speed-entry/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# diff-speed entry — make.fun "Diff two texts faster" (diff-speed-01-run-20261126)

Entry for the make.fun bounty [Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126).

A faster drop-in for makefun-diff 1.0.0: `solve.js` exports `run(input)`, which returns
makefun-diff's own patch of `input.old` into `input.new`, byte for byte — the same
common prefix/suffix trim, then Myers's greedy search with make.fun's tie-break (the
candidate reaching further into the old text wins, the deletion on a tie).

Where the speed comes from:

- Lines are interned to integer ids once (two maps: lines with and without a trailing
  newline), so every comparison in the search is an integer compare.
- The search keeps each level's furthest-reach row in an `Int32Array` (stored as
  X + 1, so 0 marks an unreachable diagonal) instead of a linked list of path objects,
  and the winning path is recovered by backtracking the stored rows, replaying the
  same tie-break at every level.
- The patch builder walks the recovered runs once, emitting hunks with 3 lines of
  context, exactly as the reference formats them.

`main.ts` is the harness driver: it reads `/input/cases.json`, answers each case with
`run`, and writes `/output/answers.json`.
