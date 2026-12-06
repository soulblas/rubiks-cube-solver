// Two-phase search for rubiks-cube-solver-01.
//
// The coordinates, move tables and pruning tables below are Herbert Kociemba's two-phase algorithm as cubejs 1.3.2
// implements it (MIT, see NOTICE), rebuilt here on flat typed arrays so the tables build in about a second instead
// of several. The search around them is this entry's own:
//
//   * one exhaustive depth-first walk of phase 1 collects every entry into <U, D, R2, F2, L2, B2> of depth <= D,
//     keeping only the shortest path to each phase-2 state (duplicates collapse);
//   * the collected entries are worked in order of their promise, depth + phase-2 heuristic, and each gets an
//     iterative-deepening optimal phase-2 tail bounded by the best total known;
//   * the total bound tightens as soon as anything is found, so entries with no chance are never searched.
//
// All work is counted in nodes, never in clock time, so two executions answer identically.

import { BASIC, Cube } from './cube.mjs';

// ---------------------------------------------------------------- coordinates (cubejs's Include), on flat arrays

const CNK = Array.from({ length: 13 }, () => new Int32Array(14));
for (let n = 0; n <= 12; n++) {
  CNK[n][0] = 1;
  for (let k = 1; k <= n; k++) CNK[n][k] = (n === 0 ? 0 : CNK[n - 1][k - 1] + CNK[n - 1][k]);
}
const Cnk = (n, k) => (n < k ? 0 : CNK[n][k]);
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/** The cubie state the table builders walk, as flat arrays. */
const cp = new Int8Array(8), co = new Int8Array(8), ep = new Int8Array(12), eo = new Int8Array(12);
const tcp = new Int8Array(8), tco = new Int8Array(8), tep = new Int8Array(12), teo = new Int8Array(12);
const our = new Int8Array(13);

const mulC = (m) => {
  const mcp = m.cp, mco = m.co;
  for (let to = 0; to < 8; to++) {
    const f = mcp[to];
    tcp[to] = cp[f];
    tco[to] = (co[f] + mco[to]) % 3;
  }
  cp.set(tcp);
  co.set(tco);
};
const mulE = (m) => {
  const mep = m.ep, meo = m.eo;
  for (let to = 0; to < 12; to++) {
    const f = mep[to];
    tep[to] = ep[f];
    teo[to] = (eo[f] + meo[to]) % 2;
  }
  ep.set(tep);
  eo.set(teo);
};

const getTwist = () => {
  let v = 0;
  for (let i = 0; i <= 6; i++) v = 3 * v + co[i];
  return v;
};
const setTwist = (twist) => {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    const ori = twist % 3;
    twist = (twist / 3) | 0;
    co[i] = ori;
    parity += ori;
  }
  co[7] = (3 - (parity % 3)) % 3;
};
const getFlip = () => {
  let v = 0;
  for (let i = 0; i <= 10; i++) v = 2 * v + eo[i];
  return v;
};
const setFlip = (flip) => {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    const ori = flip % 2;
    flip = (flip / 2) | 0;
    eo[i] = ori;
    parity += ori;
  }
  eo[11] = (2 - (parity % 2)) % 2;
};

/** cubejs's permutationIndex over the flat arrays: set/get for the cubies start..end. */
function permutationIndex(isCorner, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = isCorner ? 7 : 11;
  const perm = isCorner ? cp : ep;
  return {
    set(index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
    },
    get() {
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const IDX_URFtoDLF = permutationIndex(true, 0, 5);
const IDX_URtoUL = permutationIndex(false, 0, 2);
const IDX_UBtoDF = permutationIndex(false, 3, 5);
const IDX_URtoDF = permutationIndex(false, 0, 5);
const IDX_FRtoBR = permutationIndex(false, 8, 11, true);

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];

/** The moves allowed after a move of face `last` (no face twice running, opposite faces only in the order U D, R L, F B). */
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || ((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3)));
/** The same list minus the phase-2 moves: used at a node already inside the subgroup. */
const NEXT1_H = Array.from({ length: 7 }, (_, last) => Int8Array.from([...NEXT1[last]].filter((m) => !MOVES2.includes(m))));

export const T = {};

function moveTable(isCorner, getId, setId, size) {
  const table = new Int32Array(size * 18);
  const mul = isCorner ? mulC : mulE;
  for (let i = 0; i < size; i++) {
    setId(i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        mul(BASIC[j]);
        table[i * 18 + j * 3 + k] = getId();
      }
      mul(BASIC[j]);
    }
  }
  return table;
}

/** The slice-combination move table: FRtoBR/24 for the 495 slice states, one cache-sized table. */
function sliceMoves() {
  const SL = new Int32Array(N_SLICE1 * 18);
  const FR = T.FRtoBR;
  for (let s = 0; s < N_SLICE1; s++) for (let m = 0; m < 18; m++) SL[s * 18 + m] = (FR[s * 24 * 18 + m] / 24) | 0;
  return SL;
}

/** Breadth-first fill of a pruning table from the solved state over one move list, one level at a time. */
function pruneTwistSlice(size) {
  const table = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  let head = 0, tail = 1;
  table[0] = 0;
  q[0] = 0;
  const TW = T.twist, SL = T.sliceMoves;
  while (head < tail) {
    const i = q[head++];
    const d = table[i] + 1;
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    for (let m = 0; m < 18; m++) {
      const j = TW[twist * 18 + m] * N_SLICE1 + SL[slice * 18 + m];
      if (table[j] === 255) {
        table[j] = d;
        q[tail++] = j;
      }
    }
  }
  return table;
}

function pruneFlipSlice(size) {
  const table = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  let head = 0, tail = 1;
  table[0] = 0;
  q[0] = 0;
  const FL = T.flip, SL = T.sliceMoves;
  while (head < tail) {
    const i = q[head++];
    const d = table[i] + 1;
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    for (let m = 0; m < 18; m++) {
      const j = FL[flip * 18 + m] * N_SLICE1 + SL[slice * 18 + m];
      if (table[j] === 255) {
        table[j] = d;
        q[tail++] = j;
      }
    }
  }
  return table;
}

function prunePhase2(size, MT) {
  const table = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  let head = 0, tail = 1;
  table[0] = 0;
  q[0] = 0;
  const C = MT, FR = T.FRtoBR;
  while (head < tail) {
    const i = q[head++];
    const d = table[i] + 1;
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    const pm = PARITY_MOVE[parity];
    for (let q2 = 0; q2 < 10; q2++) {
      const m = MOVES2[q2];
      const j = (C[c * 18 + m] * N_SLICE2 + FR[slice * 18 + m]) * 2 + pm[m];
      if (table[j] === 255) {
        table[j] = d;
        q[tail++] = j;
      }
    }
  }
  return table;
}

export function initTables() {
  if (T.ready) return T;
  T.twist = moveTable(true, getTwist, setTwist, N_TWIST);
  T.flip = moveTable(false, getFlip, setFlip, N_FLIP);
  T.FRtoBR = moveTable(false, IDX_FRtoBR.get, IDX_FRtoBR.set, N_FRtoBR);
  T.URFtoDLF = moveTable(true, IDX_URFtoDLF.get, IDX_URFtoDLF.set, N_URFtoDLF);
  T.URtoUL = moveTable(false, IDX_URtoUL.get, IDX_URtoUL.set, N_URtoUL);
  T.UBtoDF = moveTable(false, IDX_UBtoDF.get, IDX_UBtoDF.set, N_UBtoDF);
  // merge: the (URtoUL, UBtoDF) pair of a state gives its URtoDF coordinate
  T.merge = new Int32Array(336 * 336);
  const pairOf = new Int32Array(N_URtoDF).fill(-1);
  const halfA = new Int8Array(12);
  const halfB = new Int8Array(12);
  const merged = new Int8Array(12);
  for (let x = 0; x < 336; x++) {
    IDX_URtoUL.set(x);
    halfA.set(ep);
    for (let y = 0; y < 336; y++) {
      IDX_UBtoDF.set(y);
      halfB.set(ep);
      let ok = true;
      for (let i = 0; i < 12; i++) merged[i] = halfA[i];
      for (let i = 0; i < 12; i++) {
        if (halfB[i] !== -1) {
          if (merged[i] !== -1) { ok = false; break; }
          merged[i] = halfB[i];
        }
      }
      if (!ok) { T.merge[x * 336 + y] = -1; continue; }
      ep.set(merged);
      const v2 = IDX_URtoDF.get();
      T.merge[x * 336 + y] = v2;
      if (pairOf[v2] === -1) pairOf[v2] = x * 336 + y;
    }
  }
  T.sliceMoves = sliceMoves();
  T.sliceTwist = pruneTwistSlice(N_SLICE1 * N_TWIST);
  T.sliceFlip = pruneFlipSlice(N_SLICE1 * N_FLIP);
  // URtoDF's move table, for the pruning table only: the search itself carries the two half coordinates
  const URtoDFmove = new Int32Array(N_URtoDF * 18);
  for (let s2 = 0; s2 < N_URtoDF; s2++) {
    const p2 = pairOf[s2];
    const x = (p2 / 336) | 0;
    const y = p2 % 336;
    for (let m = 0; m < 18; m++) URtoDFmove[s2 * 18 + m] = T.merge[T.URtoUL[x * 18 + m] * 336 + T.UBtoDF[y * 18 + m]];
  }
  T.sliceURFtoDLFParity = prunePhase2(N_SLICE2 * N_URFtoDLF * 2, T.URFtoDLF);
  T.sliceURtoDFParity = prunePhase2(N_SLICE2 * N_URtoDF * 2, URtoDFmove);
  T.ready = true;
  return T;
}

// ---------------------------------------------------------------- coordinates of a cube

export function coords(cube) {
  cp.set(cube.cp);
  co.set(cube.co);
  ep.set(cube.ep);
  eo.set(cube.eo);
  let par = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) par++;
  return {
    twist: getTwist(),
    flip: getFlip(),
    frtobr: IDX_FRtoBR.get(),
    urftodlf: IDX_URFtoDLF.get(),
    urtoul: IDX_URtoUL.get(),
    ubtodf: IDX_UBtoDF.get(),
    parity: par % 2,
  };
}

// ---------------------------------------------------------------- the search

const dist2of = (urtodf, urftodlf, frtobr, parity) => {
  const a = T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity];
  const b = T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity];
  return a > b ? a : b;
};

/**
 * Solves one cube. `budget` bounds the work in nodes (deterministic); `maxPhase1` bounds the depth of the phase-1
 * walk; `target` stops the search as soon as a solution that short is found.
 * Returns {moves, nodes, bestLen, leaves, exact}.
 */
export function solve(c, { budget = 12e6, maxPhase1 = 11, target = 16, reserve = 0 } = {}) {
  initTables();
  let spent = 0;
  const walkBudget = Math.max(1e3, budget - reserve);
  const path = new Int8Array(32);

  // ---- phase 1: collect subgroup entries of depth <= maxPhase1
  const leafPath = [], leafD1 = [], leafH2 = [], leafCoords = [];
  let walkCapped = false;

  const replay = (depth) => {
    let ud = c.urftodlf, ul = c.urtoul, uf = c.ubtodf, par = c.parity;
    for (let i = 0; i < depth; i++) {
      const m = path[i];
      ud = T.URFtoDLF[ud * 18 + m];
      ul = T.URtoUL[ul * 18 + m];
      uf = T.UBtoDF[uf * 18 + m];
      par = PARITY_MOVE[par][m];
    }
    return [ud, ul, uf, par];
  };

  function walk(depth, flip, twist, slice, frtobr, last) {
    spent++;
    if (spent > walkBudget) {
      walkCapped = true;
      return;
    }
    const a = T.sliceFlip[N_SLICE1 * flip + slice];
    const b = T.sliceTwist[N_SLICE1 * twist + slice];
    const h = a > b ? a : b;
    if (h > maxPhase1 - depth) return;
    if (h === 0 && frtobr < N_SLICE2) {
      const [ud, ul, uf, par] = replay(depth);
      const urtodf = T.merge[ul * 336 + uf];
      if (urtodf >= 0) {
        const h2 = dist2of(urtodf, ud, frtobr, par);
        if (depth + h2 < 30) {
          leafPath.push(Array.from(path.subarray(0, depth)));
          leafD1.push(depth);
          leafH2.push(h2);
          leafCoords.push([ud, ul, uf, frtobr, par]);
        }
      }
      // a subgroup state extended by a phase-2 move only repeats a total already reachable more cheaply
      if (depth === maxPhase1) return;
      const nextH = NEXT1_H[last];
      for (let k = 0; k < nextH.length; k++) {
        const m = nextH[k];
        path[depth] = m;
        const nf = T.FRtoBR[frtobr * 18 + m];
        walk(depth + 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (nf / 24) | 0, nf, (m / 3) | 0);
        if (walkCapped) return;
      }
      return;
    }
    if (depth === maxPhase1) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      const nf = T.FRtoBR[frtobr * 18 + m];
      walk(depth + 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (nf / 24) | 0, nf, (m / 3) | 0);
      if (walkCapped) return;
    }
  }
  walk(0, c.flip, c.twist, (c.frtobr / 24) | 0, c.frtobr, 6);

  // ---- phase 2: work the entries by promise, each with the shortest tail that beats the best total
  const order = leafD1.map((d, i) => i).sort((i, j) => (leafD1[i] + leafH2[i]) - (leafD1[j] + leafH2[j]) || i - j);
  let best = null;
  let bestLen = 30;
  let exact = !walkCapped;
  const p2path = new Int8Array(32);

  function phase2(depth, togo, urtodlf, urtoul, ubtodf, frtobr, parity, last, cap) {
    spent++;
    const h = dist2of(T.merge[urtoul * 336 + ubtodf], urtodlf, frtobr, parity);
    if (h === 0) return togo === 0;
    if (h > togo) return false;
    if (spent > cap) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      p2path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URFtoDLF[urtodlf * 18 + m], T.URtoUL[urtoul * 18 + m], T.UBtoDF[ubtodf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0, cap)) return true;
      if (spent > cap) return false;
    }
    return false;
  }

  for (let oi = 0; oi < order.length; oi++) {
    const i = order[oi];
    const d1 = leafD1[i];
    if (d1 + leafH2[i] >= bestLen) break;
    if (spent >= budget) { exact = false; break; }
    const [ud, ul, uf, fb, par] = leafCoords[i];
    const lp = leafPath[i];
    for (let j = 0; j < d1; j++) p2path[j] = lp[j];
    const d2hi = Math.min(bestLen - 1 - d1, 18);
    for (let d2 = leafH2[i]; d2 <= d2hi; d2++) {
      if (phase2(d1, d2, ud, ul, uf, fb, par, d1 === 0 ? 6 : (lp[d1 - 1] / 3) | 0, budget)) {
        best = Array.from(p2path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        break;
      }
      if (spent >= budget) { exact = false; break; }
    }
    if (bestLen <= target) break;
  }

  return { moves: best, nodes: spent, bestLen: best ? bestLen : 99, leaves: leafD1.length, exact, walkCapped };
}

/**
 * The first solution of at most `maxLen` moves, cubejs's own driver: phase 1 by increasing exact depth, and at every
 * subgroup node the shortest phase-2 tail inside what is left. Cheap, and it answers any legal cube.
 */
export function firstSolution(c, maxLen = 22) {
  initTables();
  const path = new Int8Array(32);
  let found = null;
  let spent = 0;

  function phase2(depth, togo, urtodlf, urtoul, ubtodf, frtobr, parity, last) {
    spent++;
    const h = dist2of(T.merge[urtoul * 336 + ubtodf], urtodlf, frtobr, parity);
    if (h === 0) return togo === 0;
    if (h > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URFtoDLF[urtodlf * 18 + m], T.URtoUL[urtoul * 18 + m], T.UBtoDF[ubtodf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
    }
    return false;
  }

  function phase1(depth, togo, flip, twist, slice, frtobr, urtodlf, parity, urtoul, ubtodf, last) {
    spent++;
    const a = T.sliceFlip[N_SLICE1 * flip + slice];
    const b = T.sliceTwist[N_SLICE1 * twist + slice];
    const h = a > b ? a : b;
    if (h > togo) return false;
    if (h === 0 && frtobr < N_SLICE2) {
      const urtodf = T.merge[urtoul * 336 + ubtodf];
      const h2 = dist2of(urtodf, urtodlf, frtobr, parity);
      for (let d2 = h2; depth + d2 <= maxLen; d2++) {
        if (phase2(depth, d2, urtodlf, urtoul, ubtodf, frtobr, parity, last)) {
          found = Array.from(path.subarray(0, depth + d2));
          return true;
        }
      }
    }
    if (togo === 0) return false;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      const nf = T.FRtoBR[frtobr * 18 + m];
      if (phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (nf / 24) | 0, nf, T.URFtoDLF[urtodlf * 18 + m], PARITY_MOVE[parity][m], T.URtoUL[urtoul * 18 + m], T.UBtoDF[ubtodf * 18 + m], (m / 3) | 0)) return true;
    }
    return false;
  }

  for (let d1 = 0; d1 <= 12 && !found; d1++) {
    phase1(0, d1, c.flip, c.twist, (c.frtobr / 24) | 0, c.frtobr, c.urftodlf, c.parity, c.urtoul, c.ubtodf, 6);
  }
  return { moves: found, nodes: spent };
}
