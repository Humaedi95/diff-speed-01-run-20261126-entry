// solve.js — fast drop-in for makefun-diff 1.0.0.
//
// Implements the specification from the competition RULES: a text is cut into
// lines after every \n (the only separator; \r is part of its line), the
// common prefix of lines is kept, then the common suffix of what is left, and
// between them a greedy Myers search from the first lines: on each diagonal
// the path reaching furthest into the old text is kept, and when a deletion
// and an insertion reach the same point the deletion's path is kept; no step
// moves past either text's end, no edge diagonal is pruned, and every run of
// equal lines is followed as far as it goes. The first path to reach both ends
// is the script. The patch is the makefun-diff/1 format: a header line, then
// hunks with up to 3 kept lines before and after each run of changes, two runs
// at most 6 kept lines apart sharing a hunk, deletions listed before
// insertions inside a run, and a '%' line after any line that ends its text
// with no newline.
//
// Speed: lines are interned to integer ids once (shared Map for both texts),
// Myers runs on Int32Arrays, the V history of every D lives in one flat
// Int32Array, and the patch is built with one array + join. No allocation of
// strings or objects happens inside the hot search loop.

function splitLines(text, out) {
  let start = 0;
  for (;;) {
    const idx = text.indexOf('\n', start);
    if (idx === -1) {
      if (start < text.length) out.push(text.slice(start));
      break;
    }
    out.push(text.slice(start, idx + 1));
    start = idx + 1;
  }
  return out;
}

export function run(input) {
  const oldText = input.old;
  const newText = input.new;

  const oldLines = splitLines(oldText, []);
  const newLines = splitLines(newText, []);
  const N = oldLines.length;
  const M = newLines.length;

  // Identical texts: the header line alone. The answer is the patch text
  // itself, one JSON string value in /output/answers.json.
  if (oldText === newText) {
    return 'makefun-diff/1 old=' + N + ' new=' + M + ' hunks=0 deleted=0 inserted=0\n';
  }

  // Intern every distinct line to an integer id (one Map shared by both texts,
  // so equal lines in old and new get the same id).
  const ids = new Map();
  const a = new Int32Array(N);
  const b = new Int32Array(M);
  let nextId = 0;
  for (let i = 0; i < N; i++) {
    const s = oldLines[i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    a[i] = id;
  }
  for (let j = 0; j < M; j++) {
    const s = newLines[j];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    b[j] = id;
  }

  // Common prefix, then common suffix of what is left.
  let p = 0;
  const pMax = N < M ? N : M;
  while (p < pMax && a[p] === b[p]) p++;
  let sfx = 0;
  const sMax = (N - p) < (M - p) ? (N - p) : (M - p);
  while (sfx < sMax && a[N - 1 - sfx] === b[M - 1 - sfx]) sfx++;
  const n = N - p - sfx;
  const m = M - p - sfx;

  // ---- Greedy Myers on a[p .. p+n) vs b[p .. p+m) ----
  // V history in one flat Int32Array: row D occupies [D*D, D*D + D] and holds,
  // for each diagonal k = 2*j - D, the furthest x reached with D edits.
  // A row entry of -1 means that diagonal was unreachable at that D.
  let cap = 1024;
  let V = new Int32Array(cap * cap);
  let Dmax = 0;
  outer:
  for (let D = 0; ; D++) {
    if ((D + 1) * (D + 1) > V.length) {
      let ncap = cap * 2;
      while ((D + 1) * (D + 1) > ncap * ncap) ncap *= 2;
      const NV = new Int32Array(ncap * ncap);
      NV.set(V);
      V = NV;
      cap = ncap;
    }
    const base = D * D;
    if (D === 0) {
      let x = 0;
      let y = 0;
      while (x < n && y < m && a[p + x] === b[p + y]) { x++; y++; }
      V[0] = x;
      if (x === n && y === m) { Dmax = 0; break; }
      continue;
    }
    const pb = (D - 1) * (D - 1);
    for (let j = 0; j <= D; j++) {
      const k = 2 * j - D;
      let delX = -1;
      let insX = -1;
      if (j > 0) {
        // Deletion: from diagonal k-1, valid only while old text is not exhausted.
        const vd = V[pb + j - 1];
        if (vd >= 0 && vd < n) delX = vd + 1;
      }
      if (j < D) {
        // Insertion: from diagonal k+1, valid only while new text is not exhausted
        // (y before the step is vi - (k + 1), so the step is valid iff vi - k <= m).
        const vi = V[pb + j];
        if (vi >= 0 && vi - k <= m) insX = vi;
      }
      if (delX < 0 && insX < 0) { V[base + j] = -1; continue; }
      // Furthest x wins; on a tie the deletion's path is kept.
      let x = delX >= insX ? delX : insX;
      let y = x - k;
      while (x < n && y < m && a[p + x] === b[p + y]) { x++; y++; }
      V[base + j] = x;
      if (x === n && y === m) { Dmax = D; break outer; }
    }
  }

  // ---- Backtrack into ops, recorded backwards ----
  // opT: 0 kept, 1 deleted, 2 inserted. opI: old-line index for 0/1, new-line
  // index for 2 (absolute indices into the full texts).
  const opT = new Int8Array(n + m + 2);
  const opI = new Int32Array(n + m + 2);
  let w = n + m + 2;
  let x = n;
  let y = m;
  for (let D = Dmax; D >= 1; D--) {
    const k = x - y;
    const j = (k + D) >> 1;
    const pb = (D - 1) * (D - 1);
    let delX = -1;
    let insX = -1;
    let vd = -1;
    let vi = -1;
    if (j > 0) {
      vd = V[pb + j - 1];
      if (vd >= 0 && vd < n) delX = vd + 1;
    }
    if (j < D) {
      vi = V[pb + j];
      if (vi >= 0 && vi - k <= m) insX = vi;
    }
    let chosenX;
    let isDel;
    if (delX >= 0 && insX >= 0) {
      if (delX >= insX) { chosenX = delX; isDel = true; }
      else { chosenX = insX; isDel = false; }
    } else if (delX >= 0) { chosenX = delX; isDel = true; }
    else { chosenX = insX; isDel = false; }
    // The snake of this D: kept lines from chosenX up to x.
    for (let t = x - 1; t >= chosenX; t--) { opT[--w] = 0; opI[w] = p + t; }
    // The one edit step of this D.
    if (isDel) {
      opT[--w] = 1; opI[w] = p + chosenX - 1;
      x = vd; y = vd - (k - 1);
    } else {
      opT[--w] = 2; opI[w] = p + (chosenX - k) - 1;
      x = vi; y = vi - (k + 1);
    }
  }
  // The D = 0 snake from (0, 0) to (x, y) — empty after the prefix trim, but
  // kept general so the walk is exact.
  for (let t = x - 1; t >= 0; t--) { opT[--w] = 0; opI[w] = p + t; }

  // ---- One op list for the whole texts: prefix + middle + suffix ----
  const midLen = (n + m + 2) - w;
  const total = p + midLen + sfx;
  const types = new Int8Array(total);
  const idxs = new Int32Array(total);
  for (let i = 0; i < p; i++) { types[i] = 0; idxs[i] = i; }
  for (let i = 0; i < midLen; i++) { types[p + i] = opT[w + i]; idxs[p + i] = opI[w + i]; }
  for (let i = 0; i < sfx; i++) { types[p + midLen + i] = 0; idxs[p + midLen + i] = N - sfx + i; }

  // ---- Group change runs into hunks (merge when <= 6 kept lines apart) ----
  const groups = [];
  let i = 0;
  while (i < total) {
    if (types[i] === 0) { i++; continue; }
    const start = i;
    let end = i + 1;
    i = end;
    for (;;) {
      let j = i;
      while (j < total && types[j] === 0) j++;
      if (j >= total) break;
      if (j - i <= 6) { end = j + 1; i = end; } else break;
    }
    groups.push([start, end]);
    i = end;
  }

  // Old/new line counts before each op index.
  const oldBefore = new Int32Array(total + 1);
  const newBefore = new Int32Array(total + 1);
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < total; i++) {
    const t = types[i];
    oldBefore[i + 1] = oldBefore[i] + (t === 2 ? 0 : 1);
    newBefore[i + 1] = newBefore[i] + (t === 1 ? 0 : 1);
    if (t === 1) deleted++;
    else if (t === 2) inserted++;
  }

  // ---- Emit the patch ----
  const out = [];
  out.push(
    'makefun-diff/1 old=' + N + ' new=' + M +
    ' hunks=' + groups.length + ' deleted=' + deleted + ' inserted=' + inserted + '\n'
  );
  for (let g = 0; g < groups.length; g++) {
    const gs = groups[g][0];
    const ge = groups[g][1];
    const hs = gs > 3 ? gs - 3 : 0;
    const he = ge + 3 < total ? ge + 3 : total;
    out.push(
      '@ ' + (oldBefore[hs] + 1) + ' ' + (oldBefore[he] - oldBefore[hs]) +
      ' ' + (newBefore[hs] + 1) + ' ' + (newBefore[he] - newBefore[hs]) + '\n'
    );
    // Within each run of changes, deletions come before insertions (the
    // run's ops are reordered, stably, so '=' context lines stay in place).
    let i = hs;
    while (i < he) {
      const t = types[i];
      if (t === 0) {
        const line = oldLines[idxs[i]];
        if (line.charCodeAt(line.length - 1) === 10) out.push('=' + line);
        else out.push('=' + line + '\n%\n');
        i++;
        continue;
      }
      let j = i;
      while (j < he && types[j] !== 0) j++;
      for (let k = i; k < j; k++) {
        if (types[k] !== 1) continue;
        const line = oldLines[idxs[k]];
        if (line.charCodeAt(line.length - 1) === 10) out.push('-' + line);
        else out.push('-' + line + '\n%\n');
      }
      for (let k = i; k < j; k++) {
        if (types[k] !== 2) continue;
        const line = newLines[idxs[k]];
        if (line.charCodeAt(line.length - 1) === 10) out.push('+' + line);
        else out.push('+' + line + '\n%\n');
      }
      i = j;
    }
  }
  return out.join('');
}
