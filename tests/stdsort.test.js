/**
 * stdsort.test.js — 写した std::sort（src/engine/stdsort.js。ADR-010 の追記 6b）が、本物の libstdc++ と同じ順に比べることを確かめる
 *
 * 比べ方の関数で比べた 2 つの値を書き出すプログラムを、本物の g++ とエンジンの手順の両方で並べ、比べる順の列を比べる。
 * 並びは、ランダム（少ない種類の値・多い種類の値）・整列済み・逆順・同じ値ばかり・山形と、McIlroy の並び
 * （3 つの中央の軸をいつも悪くし、深さの限度を超えてヒープソートに入る）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stdSort } from '../src/engine/stdsort.js';
import { runGpp } from './tools/gcc-oracle.js';

const REAL = `#include <cstdio>
#include <vector>
#include <algorithm>
int main() {
    int n;
    std::vector<int> v;
    while (scanf("%d", &n) == 1) v.push_back(n);
    std::sort(v.begin(), v.end(), [](int a, int b) { printf("%d,%d ", a, b); return a < b; });
    return 0;
}
`;

/** エンジンの手順で並べ、比べた 2 つの値の列（と、ヒープソートに入ったか） */
function engineOrder(arr, less = (x, y) => x < y) {
  const a = arr.slice(), log = [];
  const get = (x) => (typeof x === 'number' ? a[x] : x.v);
  stdSort(a.length, {
    less: (x, y) => { log.push(`${get(x)},${get(y)}`); return less(get(x), get(y)); },
    swap: (i, j) => { [a[i], a[j]] = [a[j], a[i]]; },
    take: (i) => ({ v: a[i] }),
    put: (i, t) => { a[i] = t.v; },
    move: (f, t) => { a[t] = a[f]; },
    outside: () => { throw new Error('範囲の外'); },
  });
  return { log: log.join(' '), sorted: a };
}

/** McIlroy の antiqsort：比べるたびに値を決めて、軸がいつも悪くなる並びを作る */
function killer(n) {
  const val = new Array(n).fill(null);
  const gas = n;
  let solid = 0, candidate = 0;
  const idx = [...Array(n).keys()];
  const cmp = (x, y) => {
    if (val[x] === null && val[y] === null) val[x === candidate ? x : y] = solid++;
    if (val[x] === null) candidate = x; else if (val[y] === null) candidate = y;
    return (val[x] ?? gas) - (val[y] ?? gas);
  };
  stdSort(n, {
    less: (x, y) => cmp(typeof x === 'number' ? idx[x] : x.v, typeof y === 'number' ? idx[y] : y.v) < 0,
    swap: (i, j) => { [idx[i], idx[j]] = [idx[j], idx[i]]; },
    take: (i) => ({ v: idx[i] }), put: (i, t) => { idx[i] = t.v; }, move: (f, t) => { idx[t] = idx[f]; },
    outside: () => {},
  });
  return val.map(v => v ?? gas);
}

let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const cases = [];
for (let k = 0; k < 24; k++) {
  const n = 1 + Math.floor(rnd() * 120);
  cases.push([`ランダム（${n} 個）`, Array.from({ length: n }, () => Math.floor(rnd() * (k % 3 === 0 ? 5 : 1000)))]);
}
for (const n of [17, 33, 64]) {
  cases.push([`整列済み（${n} 個）`, [...Array(n).keys()]]);
  cases.push([`逆順（${n} 個）`, [...Array(n).keys()].reverse()]);
  cases.push([`同じ値ばかり（${n} 個）`, Array(n).fill(3)]);
  cases.push([`山形（${n} 個）`, [...Array(n).keys()].map(i => Math.min(i, n - i))]);
}
for (const n of [50, 200]) cases.push([`McIlroy の並び（${n} 個。ヒープソートに入る）`, killer(n)]);

for (const [name, arr] of cases) {
  test(`std::sort の比べる順が libstdc++ と同じ：${name}`, () => {
    const real = runGpp(REAL, arr.join(' '));
    assert.equal(real.compileError, null);
    const mine = engineOrder(arr);
    assert.equal(mine.log, Buffer.from(real.stdout).toString().trim());
    assert.deepEqual(mine.sorted, arr.slice().sort((x, y) => x - y));
  });
}
