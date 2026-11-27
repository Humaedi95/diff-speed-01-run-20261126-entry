# Diff Speed — fast drop-in for makefun-diff 1.0.0

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Humaedi95/diff-speed-01-run-20261126-entry/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Humaedi95/diff-speed-01-run-20261126-entry/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A fast, dependency-free line diff that answers exactly like makefun-diff
1.0.0: it cuts texts into lines on `\n`, keeps the common prefix and suffix,
runs a greedy Myers search (deletion wins ties) between them, and prints the
`makefun-diff/1` patch. Lines are interned to integer ids once and the search
runs on typed arrays, so it is much faster than the reference while producing
byte-identical patches.

## Run

The harness runs `main.ts` (Node 22): it reads `/input/cases.json`, answers
each case with `run()` from `solve.js`, and writes `/output/answers.json`.
