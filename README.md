# rubiks-cube-solver-01 entry

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's cube solver entry for make.fun's bounty `rubiks-cube-solver-01-run-20261206`. It reads every instance under
`/input`, solves each cube, and writes a move string to `/output/<id>/solution.txt` in the half-turn metric
(`U`, `U2` and `U'` each one move).

```
node main.ts            # reads /input, writes /output
node verify.mjs /input /output
```

Node 22.18+ runs `main.ts` as it is (native type stripping); no build step, no dependencies, nothing to install.

## How it solves

Herbert Kociemba's two-phase algorithm, with the search work planned by counted nodes rather than clock time.

1. **Phase 1 walk.** One exhaustive depth-first walk collects every entry into the subgroup `<U, D, R2, F2, L2, B2>`
   of depth ≤ 11, collapsing duplicates: only the shortest path to each phase-2 state is kept.
2. **Phase-2 tails.** The collected entries are worked in order of their promise, `depth + phase-2 heuristic`, and
   each gets an iterative-deepening phase-2 search bounded by the best total found so far. The cutoff
   `depth + heuristic ≥ best` ends the loop as soon as nothing left can beat the answer in hand.
3. **Depth 12.** With budget left, the deepest walk is repeated at depth 12 on the answers still above 20 moves, with
   part of the budget held back so a walk that does not finish still contributes the entries it reached.
4. **Both directions.** A cube and its inverse are different states with the same move count: a sequence that solves
   `C^-1`, reversed and inverted, solves `C`. Two-phase quality depends on where a cube sits relative to the subgroup,
   so both are searched and the shorter answer is kept. That alone is worth about 0.6 moves a cube.
5. **Guarantee.** If a cube somehow ends a stage unanswered, a plain first-solution search answers it (≤ 22 moves).

The tables are cubejs 1.3.2's, rebuilt on flat typed arrays (about 2.5 s instead of 6 s), and every stage's node count
is fixed by the budget, so the same input always produces byte-identical output.

## Practice set, as measured

| instance | scramble | par | moves | points |
|---------:|---------:|----:|------:|-------:|
| i001 | 18 | 16 | 19 | 767 |
| i002 | 16 | 14 | 20 | 592 |
| i003 | 17 | 15 | 20 | 650 |
| i004 | 16 | 14 | 20 | 592 |
| i005 | 18 | 16 | 19 | 767 |
| i006 | 16 | 14 | 20 | 592 |
| i007 | 18 | 16 | 20 | 712 |
| i008 | 17 | 15 | 19 | 699 |
| i009 | 17 | 15 | 20 | 650 |
| i010 | 17 | 15 | 19 | 699 |

Score on the practice set: **671,986** of 1,000,000 (mean 672 points a cube), against **575,400** for the house
baseline (two-phase 1.0.0, which averages 22.0 moves here).

Wall time for the whole ten-cube set: **7.6 s of CPU** (measured 18–20 s wall on a shared machine under load), against
the 60 s budget. All 10 answers replay to solved under the kit's own `cube.mjs` (`node verify.mjs`, 10/10), and two
consecutive runs produce byte-identical files.

## Files

| file | what it is |
|------|------------|
| `main.ts` | entry point: reads `/input`, runs the stages, writes `/output/<id>/solution.txt` |
| `solver.mjs` | coordinates, move and pruning tables, the phase-1 walk, the phase-2 search, first-solution driver |
| `cube.mjs` | the kit's cube model (cubie state, face turns, facelet strings), used to parse and to verify |
| `verify.mjs` | replays every answer over `cube.txt` and asserts the cube comes out solved |
| `baseline/` | make.fun's two-phase 1.0.0, kept verbatim as the starting point and provenance |
| `NOTICE` | attribution: cubejs 1.3.2 → two-phase 1.0.0 → this entry, with licences |
| `LICENSE` | MIT |

## Licence and provenance

MIT. The cube model and the two-phase coordinates, move tables, pruning tables and first-solution driver come from
cubejs 1.3.2 (Copyright (c) 2013-2017 Petri Lehtinen, (c) 2018 Ludovic Fernandez, MIT) through make.fun's two-phase
1.0.0, whose NOTICE and LICENSE are preserved under `baseline/`. The phase-1 walk, the promise ordering, the budgets
and the two-direction search are this entry's own. See `NOTICE`.
