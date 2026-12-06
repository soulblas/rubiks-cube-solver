// make.fun bounty rubiks-cube-solver-01 entry point.
//
// Reads every instance under /input, solves each cube with a two-phase search (solver.mjs), and writes the move
// string to /output/<id>/solution.txt. One wall clock covers the whole set, so the work is planned by counted nodes,
// never by time: the same inputs always produce the same file bytes.
//
// A cube and its inverse are different states with the same move count: if a sequence solves C^-1 then the reversed,
// inverted sequence solves C, at the same length. Two-phase quality depends on where the cube sits relative to the
// subgroup phase 1 fixes, so both directions are searched and the shorter answer is kept.
//
// Each solve below is an exhaustive phase-1 walk to a fixed depth with an optimal phase-2 tail for every subgroup
// entry it reaches, worked in order of the promise each entry shows (phase-1 length + phase-2 distance). Depth 11
// costs about 1.7M nodes; depth 12 costs about 19M and is the one that shortens the hard cubes, so the deep passes
// go to the longest answers first and the budget is shared out until it runs dry:
//   1. depth 11 on the cube and on its inverse, for every cube;
//   2. depth 12 on the better direction of the longest answers, longest first, then on the second direction of what
//      is left if budget remains;
//   3. a plain first-solution search only if a cube somehow ended with nothing.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, coords, solve, firstSolution } from './solver.mjs';

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Total counted nodes for the whole set: about 40 s of this box's search rate, well inside the 60 s wall. */
const TOTAL_NODES = 195e6;
/** Tier 1: the depth-11 walk (about 1.7M) plus its tails, per direction. */
const TIER1_NODES = 2.6e6;
/** Tier 2: one depth-12 walk (about 19M) plus its tails. */
const TIER2_NODES = 26e6;
/** Tier 2 holds part of its budget back so a walk that does not finish still contributes its entries. */
const TIER2_RESERVE = 4e6;
/** Answers at or under this many moves are not worth a deep pass. */
const GOOD_ENOUGH = 18;

initTables();

/** The inverse of a cube: the state that undoes it. */
function invertCube(cube) {
  const inv = new Cube();
  for (let p = 0; p < 8; p++) {
    const q = cube.cp[p];
    inv.cp[q] = p;
    inv.co[q] = (3 - cube.co[p]) % 3;
  }
  for (let p = 0; p < 12; p++) {
    const q = cube.ep[p];
    inv.ep[q] = p;
    inv.eo[q] = cube.eo[p];
  }
  return inv;
}

/** The sequence that undoes `moves`: reversed, each turn inverted. */
function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    out[i] = ((m / 3) | 0) * 3 + (2 - (m % 3));
  }
  return out;
}

const ids = readdirSync(INPUT).sort();
const jobs = [];
for (const id of ids) {
  let text;
  try {
    text = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8');
  } catch {
    continue;
  }
  const cube = Cube.fromFacelets(text.trim());
  if (cube === null) continue;
  jobs.push({
    id,
    cube,
    dirs: [
      { c: coords(cube), flip: false, len: 99, depth: 0 },
      { c: coords(invertCube(cube)), flip: true, len: 99, depth: 0 },
    ],
    best: null,
    len: 99,
  });
}

let spent = 0;
function record(job, dir, moves, depth) {
  if (!moves) return;
  const seq = dir.flip ? invertMoves(moves) : moves;
  if (seq.length < job.len) {
    job.best = seq;
    job.len = seq.length;
  }
  if (seq.length < dir.len) {
    dir.len = seq.length;
    dir.depth = depth;
  }
}

/** One solve, with the budget it is allowed and the depth-1 walk it may take. */
function run(job, dir, depth, budget, reserve = 0) {
  if (budget < 2e5) return;
  const r = solve(dir.c, { budget, maxPhase1: depth, target: 0, reserve });
  spent += r.nodes;
  record(job, dir, r.moves, depth);
}

// ---- tier 1: both directions of every cube, at depth 11
for (const job of jobs) {
  for (const dir of job.dirs) {
    const left = TOTAL_NODES - spent;
    if (left < 3e5) break;
    run(job, dir, 11, Math.min(TIER1_NODES, left));
  }
}

// ---- tier 2: the longest answers first, one direction at a time
const worst = (a, b) => b.len - a.len || (a.id < b.id ? -1 : 1);
const byAnswer = () => jobs.slice().sort(worst);
for (let pass = 0; pass < 2; pass++) {
  let deepened = 0;
  for (const job of byAnswer()) {
    if (job.len <= GOOD_ENOUGH) break;
    const left = TOTAL_NODES - spent;
    if (left < TIER2_NODES / 2) break;
    // pass 0 deepens the direction that is already ahead, pass 1 the other one
    const dirs = job.dirs.slice().sort((a, b) => a.len - b.len || a.depth - b.depth);
    const dir = pass === 0 ? dirs[0] : dirs[1];
    if (dir.depth >= 12) continue;
    run(job, dir, 12, Math.min(TIER2_NODES, left), Math.min(TIER2_RESERVE, Math.floor(left / 4)));
    deepened++;
  }
  if (deepened === 0) break;
}

// ---- tier 3: the guarantee
for (const job of jobs) {
  if (job.best) continue;
  const r = firstSolution(job.dirs[0].c);
  job.best = r.moves ?? [];
  job.len = job.best.length;
}

// ---- answers
for (const job of jobs) {
  const moves = job.best ?? [];
  mkdirSync(join(OUTPUT, job.id), { recursive: true });
  writeFileSync(join(OUTPUT, job.id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
