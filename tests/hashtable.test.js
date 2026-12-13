/**
 * hashtable.test.js — unordered_map・unordered_set の並びとバケツの数を、本物の g++（libstdc++）と乱数の操作の列で比べる（ADR-040）
 *
 * src/engine/hashtable.js は、libstdc++ のハッシュ表の手順（ハッシュの値・バケツの数の増え方・要素を入れる位置・入れ直し）をまねる。
 * 乱数で作った操作（insert・erase・reserve・rehash・clear・写し・{ } の代入）の列を、本物とまねたものの両方で行い、
 * 操作のたびに「バケツの数と、要素のつながりの順」を比べる。キーは long long（負の数・大きな数を含む）と string と double。
 * 本物の結果は tests/.cache/ に残る（gcc-oracle.js）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGpp } from './tools/gcc-oracle.js';
import { htInsertIndex, htRehash, htBucketCount, htState, copyHt, hashKey, htPrepareAssign } from '../src/engine/hashtable.js';
import { CppString } from '../src/engine/memory.js';
import { T } from '../src/engine/types.js';

const PROBE = `#include <unordered_set>
#include <string>
#include <iostream>
#include <sstream>
using namespace std;
// 1 行に「バケツの数:要素の数:並びの文字列のハッシュ」（並びそのものを全部書くと、出力が大きくなりすぎる）
template <class C> void show(const C &c) {
    ostringstream os;
    for (const auto &x : c) os << " " << x;
    unsigned long long h = 0;
    for (unsigned char ch : os.str()) h = h * 31 + ch;
    cout << c.bucket_count() << ":" << c.size() << ":" << h << "\\n";
}
int main() {
    unordered_set<long long> si;
    unordered_set<string> ss;
    unordered_set<double> sd;
    char kind = 'i';
    string op;
    while (cin >> op) {
        if (op == "new") { cin >> kind; si.clear(); si.rehash(0); unordered_set<long long>().swap(si); unordered_set<string>().swap(ss); unordered_set<double>().swap(sd); continue; }
        if (kind == 'i') {
            long long x = 0;
            if (op != "clr" && op != "cpy" && op != "ini") cin >> x;
            if (op == "ins") si.insert(x);
            else if (op == "era") si.erase(x);
            else if (op == "res") si.reserve(x);
            else if (op == "reh") si.rehash(x);
            else if (op == "clr") si.clear();
            else if (op == "ini") si = {5, 3, 18, 1, 31, 44, 2};
            else if (op == "cpy") { unordered_set<long long> t = si; si = t; }
            show(si);
        } else if (kind == 's') {
            string k; cin >> k;
            if (op == "ins") ss.insert(k); else ss.erase(k);
            show(ss);
        } else {
            double k; cin >> k;
            if (op == "ins") sd.insert(k); else sd.erase(k);
            show(sd);
        }
    }
}
`;

/** 再現できる乱数 */
function rng(seed) {
  let s = seed >>> 0;
  return (n) => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
}

/** まねたもの（エンジンの set の値と同じ形：要素の並びの配列にハッシュ表の状態を付ける） */
class Model {
  constructor(t) { this.t = t; this.items = []; }
  key(x) { return this.t === T.string ? new CppString([...Buffer.from(x)]) : this.t === T.double ? Number(x) : BigInt(x); }
  same(a, b) { return this.t === T.string ? Buffer.from(a.bytes).equals(Buffer.from(b.bytes)) : a === b; }
  insert(x) {
    const k = this.key(x);
    if (this.items.some(y => this.same(y, k))) return;
    this.items.splice(htInsertIndex(this.items, this.items, (y) => y, k, this.t), 0, k);
  }
  erase(x) { const k = this.key(x); const i = this.items.findIndex(y => this.same(y, k)); if (i >= 0) this.items.splice(i, 1); }
  show() {
    const s = (y) => (this.t === T.string ? Buffer.from(y.bytes).toString() : this.t === T.double ? String(y) : y.toString());
    let h = 0n;
    for (const ch of Buffer.from(this.items.map(y => ` ${s(y)}`).join(''))) h = BigInt.asUintN(64, h * 31n + BigInt(ch));
    return `${htBucketCount(this.items)}:${this.items.length}:${h}`;
  }
}

test('ADR-040：unordered_set の並びとバケツの数が、乱数の操作の列で本物（libstdc++）と同じ', () => {
  const r = rng(20261214);
  const seqs = [];
  for (let n = 0; n < 150; n++) {
    const kind = ['i', 'i', 's', 'd'][r(4)];
    const ops = [];
    const len = 20 + r(200), range = [10, 50, 1000, 100000][r(4)];
    for (let i = 0; i < len; i++) {
      const p = r(100);
      const key = kind === 'i' ? String(r(range) - (r(5) === 0 ? range : 0) + (r(40) === 0 ? 2 ** 40 : 0))
        : kind === 's' ? `k${r(range)}` : String((r(400) - 200) / 4);   // double：cout の 6 桁で書ける値
      if (kind === 'i' && p < 2) ops.push(['res', String(r(300))]);
      else if (kind === 'i' && p < 4) ops.push(['reh', String(r(300))]);
      else if (kind === 'i' && p < 5) ops.push(['clr']);
      else if (kind === 'i' && p < 6) ops.push(['ini']);
      else if (kind === 'i' && p < 7) ops.push(['cpy']);
      else if (p < 25) ops.push(['era', key]);
      else ops.push(['ins', key]);
    }
    seqs.push({ kind, ops });
  }
  const input = seqs.map(q => `new ${q.kind}\n${q.ops.map(o => o.join(' ')).join('\n')}\n`).join('');
  const real = runGpp(PROBE, input);
  assert.equal(real.exitCode, 0, real.compileError ?? '');
  const lines = real.stdout.toString().split('\n');
  let at = 0;
  for (const [n, q] of seqs.entries()) {
    const m = new Model({ i: T.llong, s: T.string, d: T.double }[q.kind]);
    for (const [op, a] of q.ops) {
      if (op === 'ins') m.insert(a);
      else if (op === 'era') m.erase(a);
      else if (op === 'res') htRehash(m.items, m.items, (y) => y, m.t, Math.ceil(Number(a)));
      else if (op === 'reh') htRehash(m.items, m.items, (y) => y, m.t, Number(a));
      else if (op === 'clr') m.items.length = 0;
      else if (op === 'ini') { htPrepareAssign(m.items, m.items, (y) => y, m.t, 7); for (const x of [5, 3, 18, 1, 31, 44, 2]) m.insert(String(x)); }
      else if (op === 'cpy') { const c = m.items.slice(); copyHt(c, m.items); m.items.length = 0; m.items.push(...c); copyHt(m.items, c); }
      assert.equal(m.show(), lines[at], `列 ${n}（${q.kind}）の ${op} ${a ?? ''}`);
      at++;
    }
  }
  assert.ok(at > 5000, `比べた操作の数 ${at}`);
});

test('ADR-040：std::hash の値（string は _Hash_bytes、0.0 と -0.0 は同じ、負の整数は size_t に）が本物と同じ', () => {
  const src = `#include <string>
#include <iostream>
#include <functional>
int main() {
    std::cout << std::hash<std::string>{}("") << " " << std::hash<std::string>{}("abc") << " " << std::hash<std::string>{}("hello world!xyz") << "\\n";
    std::cout << std::hash<double>{}(1.5) << " " << std::hash<double>{}(-0.0) << " " << std::hash<float>{}(2.5f) << "\\n";
    std::cout << std::hash<int>{}(-1) << " " << std::hash<char>{}('A') << " " << std::hash<bool>{}(true) << "\\n";
}
`;
  const real = runGpp(src).stdout.toString();
  const s = (x) => new CppString([...Buffer.from(x)]);
  const mine = `${hashKey(s(''), T.string)} ${hashKey(s('abc'), T.string)} ${hashKey(s('hello world!xyz'), T.string)}\n`
    + `${hashKey(1.5, T.double)} ${hashKey(-0, T.double)} ${hashKey(2.5, T.float)}\n`
    + `${hashKey(-1, T.int)} ${hashKey(65, T.int)} ${hashKey(true, T.bool)}\n`;
  assert.equal(mine, real);
  assert.equal(htState([]).n, 1);   // はじめのバケツの数は 1
});
