// make.fun bounty rubiks-cube-solver-01 entry point.
//
// Reads every instance under /input, solves each cube with a two-phase search (solver.mjs), and writes the move
// string to /output/<id>/solution.txt. One wall clock covers the whole set, so the work is planned by counted nodes,
// never by time: the same inputs always produce the same file bytes.
//
// A cube and its inverse are different states with the same move count: if a sequence solves C^-1 then the reversed,
// inverted sequence solves C, at the same length. Two-phase search quality depends on where the cube sits relative to
// the subgroup phase 1 fixes, so both directions are searched and the shorter answer is kept.
//
// Stages, per cube:
//   1. an exhaustive phase-1 walk to depth 11 with an optimal phase-2 tail for every subgroup entry found, run on the
//      cube and on its inverse;
//   2. a deeper phase-1 walk (depth 12) on the answers still above 20 moves, part of its budget held back so a walk
//      that does not finish still contributes the entries it reached;
//   3. a plain first-solution search only if a cube somehow ended with nothing.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, coords, solve, firstSolution } from './solver.mjs';

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Total search nodes for the whole set. */
const TOTAL_NODES = 78e6;
/** Stage 1: the depth-11 walk plus every phase-2 tail it reaches, per direction. */
const STAGE1_NODES = 4.5e6;
/** Stage 2: one depth-12 walk, most of it for the walk and the rest for the tails. */
const STAGE2_NODES = 7e6;
const STAGE2_RESERVE = 2e6;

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
      { c: coords(cube), flip: false, len: 99 },
      { c: coords(invertCube(cube)), flip: true, len: 99 },
    ],
    best: null,
    len: 99,
  });
}

let spent = 0;
function record(job, dir, moves) {
  if (!moves) return;
  const seq = dir.flip ? invertMoves(moves) : moves;
  if (seq.length < job.len) {
    job.best = seq;
    job.len = seq.length;
  }
  if (seq.length < dir.len) dir.len = seq.length;
}

// ---- stage 1: both directions, each solve given an equal share of what is left
let solvesLeft = jobs.length * 2;
for (const job of jobs) {
  for (const dir of job.dirs) {
    const share = Math.floor((TOTAL_NODES - spent - 3e6) / Math.max(1, solvesLeft));
    const budget = Math.max(1.2e6, Math.min(STAGE1_NODES, share));
    solvesLeft--;
    const r = solve(dir.c, { budget, maxPhase1: 11, target: 19 });
    spent += r.nodes;
    record(job, dir, r.moves);
  }
}

// ---- stage 2: the longest answers first, on the direction with the most room
const order = jobs.slice().sort((a, b) => b.len - a.len || (a.id < b.id ? -1 : 1));
for (const job of order) {
  if (job.len <= 20) continue;
  const dirs = job.dirs.slice().sort((a, b) => b.len - a.len);
  for (const dir of dirs) {
    const left = TOTAL_NODES - spent;
    if (left <= 1e6) break;
    const r = solve(dir.c, {
      budget: Math.min(STAGE2_NODES, left),
      maxPhase1: 12,
      target: 19,
      reserve: Math.min(STAGE2_RESERVE, Math.floor(left / 3)),
    });
    spent += r.nodes;
    record(job, dir, r.moves);
    if (job.len <= 20) break;
  }
}

// ---- stage 3: the guarantee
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
