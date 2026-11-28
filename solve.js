// Faster drop-in for makefun-diff 1.0.0: same patch, byte for byte, by the same rule
// (common prefix/suffix trim, then Myers's greedy search with make.fun's tie-break:
// the candidate reaching further into the old text wins, the deletion on a tie).
// The search keeps each level's furthest-reach row (stored as X + 1, 0 = unreachable)
// and backtracks the winning path; no per-step objects, no sentinel fills.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const OPCHAR = ['=', '-', '+'];

/** A text's lines and each line's id. A line is stored as its text without the "\n";
 *  every line but a text's last has one, and `noNlLast` says the last has none.
 *  Equal lines (code units, "\n" included) share an id: lines with a "\n" key one map
 *  by their text, a last line without one keys the other. */
function tokenizeIds(text, idsNl, idsNoNl) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const noNlLast = parts[last] !== '';
  const count = last + (noNlLast ? 1 : 0);
  const lines = new Array(count);
  const lineIds = new Int32Array(count);
  for (let i = 0; i < last; i++) {
    const part = parts[i];
    lines[i] = part;
    let id = idsNl.get(part);
    if (id === undefined) { id = idsNl.size; idsNl.set(part, id); }
    lineIds[i] = id;
  }
  if (noNlLast) {
    const part = parts[last];
    lines[last] = part;
    let id = idsNoNl.get(part);
    if (id === undefined) { id = -1 - idsNoNl.size; idsNoNl.set(part, id); }
    lineIds[last] = id;
  }
  return { lines, lineIds, noNlLast };
}

/**
 * The edit runs of A into B (line-id arrays, the middles only), as a flat array
 * [kind, count, kind, count, ...] in order, by make.fun's Myers rule.
 */
function editRuns(A, B) {
  const oldLen = A.length;
  const newLen = B.length;
  const levels = [];
  // d = 0: the snake from the start.
  let s0 = 0;
  while (s0 < oldLen && s0 < newLen && A[s0] === B[s0]) s0++;
  levels.push(new Int32Array([s0 + 1]));
  let winD = s0 >= oldLen && s0 >= newLen ? 0 : -1;

  const maxEdit = oldLen + newLen;
  for (let d = 1; winD < 0 && d <= maxEdit; d++) {
    const prev = levels[d - 1];
    const cur = new Int32Array(d + 1);
    levels.push(cur);
    // j = 0: only an insertion, from prev[0] (diagonal -d).
    {
      const sa = prev[0];
      let done = false;
      if (sa > 0 && sa - 1 + d - 1 < newLen) {
        let x = sa - 1;
        let y = x + d;
        while (x < oldLen && y < newLen && A[x] === B[y]) { x++; y++; }
        cur[0] = x + 1;
        if (x >= oldLen && y >= newLen) { winD = d; done = true; }
      } else cur[0] = 0;
      if (done) break;
    }
    for (let j = 1; j < d; j++) {
      const sr = prev[j - 1];
      const xDel = sr > 0 && sr <= oldLen ? sr : -1;
      const sa = prev[j];
      const xIns = sa > 0 && sa - 1 - (2 * j - d + 1) < newLen ? sa - 1 : -1;
      if (xDel < 0 && xIns < 0) { cur[j] = 0; continue; }
      let x = xDel >= xIns ? xDel : xIns;
      let y = x - (2 * j - d);
      while (x < oldLen && y < newLen && A[x] === B[y]) { x++; y++; }
      cur[j] = x + 1;
      if (x >= oldLen && y >= newLen) { winD = d; break; }
    }
    if (winD >= 0) break;
    // j = d: only a deletion, from prev[d - 1] (diagonal d).
    {
      const sr = prev[d - 1];
      if (sr > 0 && sr <= oldLen) {
        let x = sr;
        let y = x - d;
        while (x < oldLen && y < newLen && A[x] === B[y]) { x++; y++; }
        cur[d] = x + 1;
        if (x >= oldLen && y >= newLen) winD = d;
      } else cur[d] = 0;
    }
  }
  if (winD < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack the winning path from (oldLen, newLen), collecting (kind, count) in reverse.
  const rev = [];
  let x = oldLen;
  let y = newLen;
  for (let d = winD; d >= 1; d--) {
    const k = x - y;
    const j = (k + d) >> 1;
    const prev = levels[d - 1];
    let xDel = -1;
    if (j > 0) {
      const sr = prev[j - 1];
      if (sr > 0 && sr <= oldLen) xDel = sr;
    }
    let xIns = -1;
    if (j < d) {
      const sa = prev[j];
      if (sa > 0 && sa - 1 - (k + 1) < newLen) xIns = sa - 1;
    }
    const byDeletion = xDel >= xIns;
    const xPre = byDeletion ? xDel : xIns;
    const snake = x - xPre;
    if (snake > 0) rev.push(KEEP, snake);
    if (byDeletion) {
      rev.push(DELETE, 1);
      x = xPre - 1;
      y = xPre - k;
    } else {
      rev.push(INSERT, 1);
      x = xPre;
      y = xPre - k - 1;
    }
  }
  if (x > 0) rev.push(KEEP, x); // the d = 0 snake

  // Reverse into forward order, merging neighbouring runs of one kind.
  const runs = [];
  for (let i = rev.length - 2; i >= 0; i -= 2) {
    const kind = rev[i];
    const count = rev[i + 1];
    const top = runs.length - 2;
    if (top >= 0 && runs[top] === kind) runs[top + 1] += count;
    else runs.push(kind, count);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line and its newline,
 *  and "%" on its own line when it had no newline. */
function written(op, part, hasNl) {
  return hasNl ? op + part + '\n' : op + part + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const idsNl = new Map();
  const idsNoNl = new Map();
  const ta = tokenizeIds(input.old, idsNl, idsNoNl);
  const tb = tokenizeIds(input.new, idsNl, idsNoNl);
  const a = ta.lines;
  const b = tb.lines;
  const A = ta.lineIds;
  const B = tb.lineIds;
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push(KEEP, prefix);
  const mid = editRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix));
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suffix > 0) runs.push(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const kind = runs[i];
    const count = runs[i + 1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(OPCHAR[KEEP], a[at], !(ta.noNlLast && at === n - 1)));
      for (let i = 0; i < c.dels; i++) out.push(written(OPCHAR[DELETE], a[c.o + i], !(ta.noNlLast && c.o + i === n - 1)));
      for (let i = 0; i < c.ins; i++) out.push(written(OPCHAR[INSERT], b[c.p + i], !(tb.noNlLast && c.p + i === m - 1)));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(OPCHAR[KEEP], a[at], !(ta.noNlLast && at === n - 1)));
  }
  return out.join('');
}
