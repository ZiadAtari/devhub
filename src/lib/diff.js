/* Myers O(ND) diff over arrays. Returns [{ t: '=', '-', '+', a, b }] where a/b are indexes
   into the old/new arrays. Common prefix/suffix are trimmed first so typical edits are cheap. */
export function diffArrays(A, B, maxD = 4000) {
  let pre = 0;
  while (pre < A.length && pre < B.length && A[pre] === B[pre]) pre++;
  let suf = 0;
  while (suf < A.length - pre && suf < B.length - pre && A[A.length - 1 - suf] === B[B.length - 1 - suf]) suf++;
  const a = A.slice(pre, A.length - suf),
    b = B.slice(pre, B.length - suf);
  const n = a.length,
    m = b.length,
    ops = [];
  for (let i = 0; i < pre; i++) ops.push({ t: '=', a: i, b: i });
  let gaveUp = false;
  if (n || m) {
    const mid =
      n === 0 ? b.map((_, j) => ({ t: '+', b: j })) : m === 0 ? a.map((_, i) => ({ t: '-', a: i })) : core(a, b, maxD);
    gaveUp = !!mid.gaveUp;
    mid.forEach(o =>
      ops.push({ t: o.t, a: o.a != null ? o.a + pre : undefined, b: o.b != null ? o.b + pre : undefined }),
    );
  }
  for (let i = 0; i < suf; i++) ops.push({ t: '=', a: A.length - suf + i, b: B.length - suf + i });
  if (gaveUp) ops.gaveUp = true; // the middle part is shown as all removed, then all added
  return ops;
}
/** A unified diff that `patch` and `git apply` accept. `a` and `b` are the texts split on newlines; `eolA` and
    `eolB` say whether each text ended with one. */
export function unifiedPatch(a, b, { eolA = true, eolB = true, key = s => s } = {}) {
  // a final newline is not a line of its own
  const lines = (list, eol) => (eol && list.length && list[list.length - 1] === '' ? list.slice(0, -1) : list);
  const A = lines(a, eolA),
    B = lines(b, eolB);
  // a last line without a newline differs from the same text with one
  const keys = (list, eol) => list.map((s, i) => key(s) + (!eol && i === list.length - 1 ? '\n\\' : ''));
  const ops = diffArrays(keys(A, eolA), keys(B, eolB));
  const out = ['--- original', '+++ changed'],
    // group changes closer than 7 lines into one hunk, with 3 lines of context around it
    groups = [];
  ops.forEach((x, i) => {
    if (x.t === '=') return;
    const g = groups[groups.length - 1];
    if (g && i - g[1] <= 7) g[1] = i;
    else groups.push([i, i]);
  });
  const push = (mark, list, i, eol) => {
    out.push(mark + list[i]);
    if (!eol && i === list.length - 1) out.push('\\ No newline at end of file');
  };
  for (const [f, l] of groups) {
    const s0 = Math.max(0, f - 3),
      seg = ops.slice(s0, Math.min(ops.length, l + 4)),
      pre = ops.slice(0, s0);
    const na = seg.filter(x => x.t !== '+').length,
      nb = seg.filter(x => x.t !== '-').length,
      a0 = pre.filter(x => x.t !== '+').length,
      b0 = pre.filter(x => x.t !== '-').length;
    // a side with no lines starts at the line before the hunk
    out.push(`@@ -${a0 + (na ? 1 : 0)},${na} +${b0 + (nb ? 1 : 0)},${nb} @@`);
    seg.forEach(x => (x.t === '+' ? push('+', B, x.b, eolB) : push(x.t === '=' ? ' ' : '-', A, x.a, eolA)));
  }
  return out.join('\n') + '\n';
}

function core(a, b, maxD) {
  const n = a.length,
    m = b.length,
    max = n + m,
    off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace = [];
  let found = false,
    D = 0;
  for (let d = 0; d <= max; d++) {
    if (d > maxD) break; // give up: too different, fall back to replace-all
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        found = true;
        D = d;
        break;
      }
    }
    if (found) break;
  }
  if (!found)
    return Object.assign([...a.map((_, i) => ({ t: '-', a: i })), ...b.map((_, j) => ({ t: '+', b: j }))], {
      gaveUp: true,
    });
  // backtrack
  const out = [];
  let x = n,
    y = m;
  for (let d = D; d > 0; d--) {
    const tv = trace[d],
      get = k => tv[k + d + 1]; // trace[d] holds v before step d, for k in [-d-1, d+1]
    const k = x - y;
    const prevK = k === -d || (k !== d && get(k - 1) < get(k + 1)) ? k + 1 : k - 1;
    const prevX = get(prevK),
      prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      out.push({ t: '=', a: x, b: y });
    }
    if (x === prevX) {
      y--;
      out.push({ t: '+', b: y });
    } else {
      x--;
      out.push({ t: '-', a: x });
    }
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    out.push({ t: '=', a: x, b: y });
  }
  return out.reverse();
}
