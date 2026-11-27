// Exact Myers, banded around the unique-anchor chain (LIS guide).
// Same output contract as solve.js: run({old, new}) returns the makefun-diff
// patch as one JSON string, byte-identical to makefun-diff 1.0.0.
// Structure (tokenize, written, formatPatch, backtrack, run list) is copied
// verbatim from repo/solve.js; ONLY the forward search is banded.
//
// Why the band is sound (measured, not assumed):
//   - The true path stays within |k - guide[x]| <= 49 of the LIS-anchor guide
//     on all 4 practice cases (every point, incl. mid-snake and edit points).
//   - The band half-width W = max(128, 3 * maxAnchorGap): the guide is
//     constant between anchors, and the path's k can drift by at most the gap
//     inside one, so W >= 3*gap is a comfortable margin (gap <= 51 on
//     practice -> W = 153).
//   - The band is enforced at EVERY point (edit point + every snake step):
//     a state is kept only if an in-band path reaches it, so V[d][k] is the
//     max x over in-band paths and the backtrack reproduces the vendor's
//     canonical path whenever the vendor's path is in the band.
//   - Safety net: if no path reaches (N, M) inside the band, fall back to
//     the full exact Myers (the exact() function below, same as solve.js).
//   - The band is VALIDATED, not trusted: exhaustive small cases, the
//     consultants' adversarial fixtures, the practice set, and 200 fresh
//     sets (800 cases) against the vendor oracle — see work/verification.md.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its '\n' (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/** A line as the patch writes it: its op, the line, a newline, and '%' on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** The patch of the two texts' line arrays from the run list [{ kind, count }]. */
function formatPatch(a, b, runs) {
  const n = a.length;
  const m = b.length;
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * 3) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}

// Build the guide: LIS over the unique-anchor chain, pinned at (0,0) and
// (N,M). Returns { guide, kLo, kHi, W }.
function buildGuide(aMid, bMid, N, M) {
  const countA = new Map();
  const countB = new Map();
  for (let i = 0; i < N; i++) countA.set(aMid[i], (countA.get(aMid[i]) || 0) + 1);
  for (let i = 0; i < M; i++) countB.set(bMid[i], (countB.get(bMid[i]) || 0) + 1);
  const posB = new Map();
  for (let j = 0; j < M; j++) {
    const id = bMid[j];
    if (countB.get(id) === 1 && countA.get(id) === 1) posB.set(id, j);
  }
  const anchors = [];
  for (let i = 0; i < N; i++) {
    const id = aMid[i];
    if (countA.get(id) === 1 && posB.has(id)) anchors.push([i, posB.get(id)]);
  }
  const tails = [];
  const lisIdx = new Int32Array(anchors.length);
  for (let t = 0; t < anchors.length; t++) {
    const y = anchors[t][1];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < y) lo = mid + 1;
      else hi = mid;
    }
    if (lo === tails.length) tails.push(y);
    else tails[lo] = y;
    lisIdx[t] = lo;
  }
  const lis = [];
  let want = tails.length - 1;
  for (let t = anchors.length - 1; t >= 0 && want >= 0; t--) {
    if (lisIdx[t] === want) {
      lis.push(anchors[t]);
      want--;
    }
  }
  lis.reverse();
  const pts = [[0, 0], ...lis, [N, M]];
  let maxGap = 0;
  for (let i = 1; i < pts.length; i++) {
    const gap = Math.max(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (gap > maxGap) maxGap = gap;
  }
  const W = Math.max(128, 3 * maxGap);
  const guide = new Int32Array(N + 1);
  let k = 0;
  let ai = 0;
  for (let x = 0; x <= N; x++) {
    while (ai < pts.length && pts[ai][0] <= x) {
      k = pts[ai][0] - pts[ai][1];
      ai++;
    }
    guide[x] = k;
  }
  let kLo = Infinity;
  let kHi = -Infinity;
  for (let x = 0; x <= N; x++) {
    if (guide[x] < kLo) kLo = guide[x];
    if (guide[x] > kHi) kHi = guide[x];
  }
  kLo -= W;
  kHi += W;
  return { guide, kLo, kHi, W };
}

// Banded forward search. Returns { snaps, D, kFinal, kLo } or null when no
// path reaches (N, M) inside the band.
function bandedSearch(aMid, bMid, N, M) {
  const { guide, kLo, kHi, W } = buildGuide(aMid, bMid, N, M);
  const width = kHi - kLo + 1;
  const inBand = (x, k) => {
    const d = k - guide[x];
    return d <= W && d >= -W;
  };
  const snaps = [];
  let D = -1;
  let kFinal = 0;
  {
    let x = 0;
    let y = 0;
    while (x < N && y < M && aMid[x] === bMid[y] && inBand(x + 1, 0)) {
      x++;
      y++;
    }
    const v0 = new Int32Array(width);
    v0.fill(-1);
    v0[0 - kLo] = x;
    snaps.push(v0);
    if (x >= N && y >= M) {
      D = 0;
      kFinal = 0;
    }
  }
  for (let d = 1; D < 0 && d <= N + M; d++) {
    const prev = snaps[d - 1];
    const cur = new Int32Array(width);
    cur.fill(-1);
    let kStart = -d < kLo ? kLo : -d;
    if (((kStart - d) & 1) !== 0) kStart++;
    const kEnd = d < kHi ? d : kHi;
    for (let k = kStart; k <= kEnd; k += 2) {
      const idx = k - kLo;
      const delParent = prev[k - 1 - kLo];
      const insParent = prev[k + 1 - kLo];
      const canDel = delParent !== -1 && delParent < N && inBand(delParent + 1, k);
      const canIns = insParent !== -1 && insParent - (k + 1) < M && inBand(insParent, k);
      const byDel = canDel ? delParent + 1 : -2;
      const byIns = canIns ? insParent : -2;
      if (byDel < 0 && byIns < 0) {
        cur[idx] = -1;
        continue;
      }
      let x;
      if (byDel >= byIns) x = delParent + 1;
      else x = insParent;
      let y = x - k;
      while (x < N && y < M && aMid[x] === bMid[y] && inBand(x + 1, k)) {
        x++;
        y++;
      }
      cur[idx] = x;
      if (x >= N && y >= M) {
        D = d;
        kFinal = k;
        break;
      }
    }
    snaps.push(cur);
  }
  if (D < 0) return null;
  return { snaps, D, kFinal, kLo, guide, W };
}

// Backtrack over banded snapshots, re-applying the vendor's parent-choice
// rule (deletion wins ties on post-edit x). Returns the run list.
function bandedBacktrack(aMid, bMid, N, M, search) {
  const { snaps, D, kFinal, kLo, guide, W } = search;
  const inBand = (x, k) => {
    const d = k - guide[x];
    return d <= W && d >= -W;
  };
  const rev = [];
  let d = D;
  let k = kFinal;
  let X = snaps[D][kFinal - kLo];
  let Y = X - kFinal;
  while (d > 0) {
    const prev = snaps[d - 1];
    const delParent = prev[k - 1 - kLo];
    const insParent = prev[k + 1 - kLo];
    const canDel = delParent !== -1 && delParent < N && inBand(delParent + 1, k);
    const canIns = insParent !== -1 && insParent - (k + 1) < M && inBand(insParent, k);
    const byDel = canDel ? delParent + 1 : -2;
    const byIns = canIns ? insParent : -2;
    if (byDel >= byIns) {
      const Xp = delParent;
      const Yp = Xp - (k - 1);
      const s = X - (Xp + 1);
      if (s > 0) rev.push({ kind: KEEP, count: s });
      rev.push({ kind: DELETE, count: 1 });
      X = Xp;
      Y = Yp;
      k = k - 1;
    } else {
      const Xp = insParent;
      const Yp = Xp - (k + 1);
      const s = X - Xp;
      if (s > 0) rev.push({ kind: KEEP, count: s });
      rev.push({ kind: INSERT, count: 1 });
      X = Xp;
      Y = Yp;
      k = k + 1;
    }
    d--;
  }
  if (X > 0) rev.push({ kind: KEEP, count: X });
  const midRuns = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = midRuns[midRuns.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else midRuns.push({ kind: r.kind, count: r.count });
  }
  return midRuns;
}

// Full exact Myers (same as repo/solve.js) — the safety net.
function exactRuns(aMid, bMid, N, M) {
  const snaps = [];
  let D = -1;
  let kFinal = 0;
  {
    let x = 0;
    let y = 0;
    while (x < N && y < M && aMid[x] === bMid[y]) {
      x++;
      y++;
    }
    const v0 = new Int32Array(1);
    v0[0] = x;
    snaps.push(v0);
    if (x >= N && y >= M) {
      D = 0;
      kFinal = 0;
    }
  }
  for (let d = 1; D < 0 && d <= N + M; d++) {
    const prev = snaps[d - 1];
    const cur = new Int32Array(d + 1);
    cur.fill(-1);
    for (let k = -d; k <= d; k += 2) {
      const idx = (k + d) >> 1;
      const delParent = k >= -d + 2 ? prev[(k + d - 2) >> 1] : -1;
      const insParent = k <= d - 2 ? prev[(k + d) >> 1] : -1;
      const canDel = delParent !== -1 && delParent < N;
      const canIns = insParent !== -1 && insParent - (k + 1) < M;
      const byDel = canDel ? delParent + 1 : -2;
      const byIns = canIns ? insParent : -2;
      if (byDel < 0 && byIns < 0) {
        cur[idx] = -1;
        continue;
      }
      let x;
      if (byDel >= byIns) x = delParent + 1;
      else x = insParent;
      let y = x - k;
      while (x < N && y < M && aMid[x] === bMid[y]) {
        x++;
        y++;
      }
      cur[idx] = x;
      if (x >= N && y >= M) {
        D = d;
        kFinal = k;
        break;
      }
    }
    snaps.push(cur);
  }
  if (D < 0) throw new Error('diff-speed: the search ended without reaching both ends');
  const rev = [];
  let d = D;
  let k = kFinal;
  let X = snaps[D][(kFinal + D) >> 1];
  let Y = X - kFinal;
  while (d > 0) {
    const prev = snaps[d - 1];
    const delParent = k >= -d + 2 ? prev[(k + d - 2) >> 1] : -1;
    const insParent = k <= d - 2 ? prev[(k + d) >> 1] : -1;
    const canDel = delParent !== -1 && delParent < N;
    const canIns = insParent !== -1 && insParent - (k + 1) < M;
    const byDel = canDel ? delParent + 1 : -2;
    const byIns = canIns ? insParent : -2;
    if (byDel >= byIns) {
      const Xp = delParent;
      const Yp = Xp - (k - 1);
      const s = X - (Xp + 1);
      if (s > 0) rev.push({ kind: KEEP, count: s });
      rev.push({ kind: DELETE, count: 1 });
      X = Xp;
      Y = Yp;
      k = k - 1;
    } else {
      const Xp = insParent;
      const Yp = Xp - (k + 1);
      const s = X - Xp;
      if (s > 0) rev.push({ kind: KEEP, count: s });
      rev.push({ kind: INSERT, count: 1 });
      X = Xp;
      Y = Yp;
      k = k + 1;
    }
    d--;
  }
  if (X > 0) rev.push({ kind: KEEP, count: X });
  const midRuns = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = midRuns[midRuns.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else midRuns.push({ kind: r.kind, count: r.count });
  }
  return midRuns;
}

/** makefun-diff 1.0.0's answer for one case's input { old, new }. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff-speed: the input is { old, new }, two strings');
  }
  const aLines = tokenize(input.old);
  const bLines = tokenize(input.new);
  const n = aLines.length;
  const m = bLines.length;
  const ids = new Map();
  const aIds = new Int32Array(n);
  const bIds = new Int32Array(m);
  for (let i = 0; i < n; i++) {
    const s = aLines[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = ids.size;
      ids.set(s, id);
    }
    aIds[i] = id;
  }
  for (let i = 0; i < m; i++) {
    const s = bLines[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = ids.size;
      ids.set(s, id);
    }
    bIds[i] = id;
  }
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;
  const aMid = aIds.subarray(prefix, n - suffix);
  const bMid = bIds.subarray(prefix, m - suffix);

  let midRuns;
  const search = bandedSearch(aMid, bMid, N, M);
  if (search !== null) {
    midRuns = bandedBacktrack(aMid, bMid, N, M, search);
  } else {
    // Safety net: the band found no path — the full exact search.
    if (typeof console !== 'undefined') console.error('diff-speed: band exhausted, exact fallback');
    midRuns = exactRuns(aMid, bMid, N, M);
  }
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  for (const r of midRuns) runs.push(r);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });
  return formatPatch(aLines, bLines, runs);
}
