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
