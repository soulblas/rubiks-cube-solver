// Verifier: replays every answer over the instance's own cube.txt with the kit's cube model (cube.mjs) and checks
// that the cube comes out solved, that every token is a legal move from the 18, and that the file is inside the size
// and format the grader reads.
//
//   node verify.mjs <input-dir> <output-dir>
//
// Exit code 0 when every instance passes, 1 otherwise.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, parseMoves } from './cube.mjs';

const IN = process.argv[2] ?? '/input';
const OUT = process.argv[3] ?? '/output';

let pass = 0;
let total = 0;
let failed = false;

for (const id of readdirSync(IN).sort()) {
  let text;
  try {
    text = readFileSync(join(IN, id, 'cube.txt'), 'utf8');
  } catch {
    continue;
  }
  const cube = Cube.fromFacelets(text.trim());
  if (cube === null) {
    console.log(`${id} SKIP cube.txt names no cube`);
    continue;
  }
  total++;
  let answer = null;
  let problem = null;
  try {
    const path = join(OUT, id, 'solution.txt');
    const st = statSync(path);
    if (!st.isFile()) problem = 'not a regular file';
    else if (st.size > 1024) problem = `over 1024 bytes (${st.size})`;
    else answer = readFileSync(path, 'utf8');
  } catch {
    problem = 'missing';
  }
  if (answer === null) {
    console.log(`${id} FAIL ${problem}`);
    failed = true;
    continue;
  }
  if (!/^[URFDLB2'\s]*$/.test(answer)) {
    console.log(`${id} FAIL characters outside the move alphabet`);
    failed = true;
    continue;
  }
  const moves = parseMoves(answer);
  if (moves === null) {
    console.log(`${id} FAIL a token is no move`);
    failed = true;
    continue;
  }
  const solved = cube.clone().apply(moves).isSolved();
  if (!solved) {
    console.log(`${id} FAIL replay leaves the cube unsolved (${moves.length} moves)`);
    failed = true;
    continue;
  }
  pass++;
  console.log(`${id} ok ${moves.length} moves, ${answer.trim().length} bytes of moves`);
}

console.log(`\n${pass}/${total} instances verified`);
process.exit(failed || pass !== total ? 1 : 0);
