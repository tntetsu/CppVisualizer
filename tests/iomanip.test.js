/**
 * iomanip.test.js — <iomanip> の操作子を、本物の g++（libstdc++）と大量の組み合わせで比べる（ADR-052。printf の tests/format.test.js と同じ考え方）
 *
 * 操作子（幅・埋める文字・寄せ・基数・小数の書き方・精度・印）と値を乱数で組み合わせた cout << … の行を並べたプログラムを作り、
 * g++ とエンジンの両方で実行して、出力を 1 行ずつ比べる。
 *
 * 書式の状態は行をまたいで残るので、「setw は次の 1 つだけ、ほかは効き続ける」ことも同時に比べている
 * （1 行に、操作子のあとの値と、何も付けない同じ値を並べる）。半分の行は ostringstream に書いて、str() を出す。
 * ストリームごとに書式の状態が別であることも、cout と ostringstream を交ぜて比べる。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGpp } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';

/** 再現できる乱数（xorshift） */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2 ** 32; };
}

const FLAGS = ['fixed', 'scientific', 'defaultfloat', 'left', 'right', 'internal', 'hex', 'dec', 'oct', 'boolalpha', 'noboolalpha',
  'showpoint', 'noshowpoint', 'showpos', 'noshowpos', 'showbase', 'noshowbase', 'uppercase', 'nouppercase'];
const FILLS = ["' '", "'*'", "'0'", "'.'", "'_'"];

function program(seed, lines) {
  const r = rng(seed);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const value = () => {
    const k = r();
    if (k < 0.3) return String(pick([0, 1, -1, 7, 42, -42, 255, 1000, 65535, -65536, 123456789, 2147483647, int(-9999, 9999)]));
    if (k < 0.6) {
      const v = pick([0, 1, -1, 0.5, 2.5, 3.14159265, -2.75, 100, 1234.5678, 0.000123456, 1e10, 1.5e-7, 123456789.125, 9.9999999, 0.1, int(0, 100000) / 1000]);
      const s = String(v);
      return /[.e]/.test(s) ? s : `${s}.0`;
    }
    if (k < 0.7) return pick(['"ab"', '"hello"', '""', 'string("xyz")', '"a b c"']);
    if (k < 0.78) return pick(["'c'", "'Z'", "'7'"]);
    if (k < 0.86) return pick(['true', 'false', '(3 > 2)', '(1 == 2)']);
    if (k < 0.93) return pick(['123456789012LL', '-9000000000LL', '0LL', '4000000000U', '255U', '18446744073709551615ULL']);
    return pick(['1.5f', '0.1f', '(short)-3', '(unsigned char)65', '(long)77']);
  };
  const manip = () => {
    const k = r();
    if (k < 0.3) return `setw(${int(0, 12)})`;
    if (k < 0.42) return `setfill(${pick(FILLS)})`;
    if (k < 0.57) return `setprecision(${int(0, 10)})`;
    return pick(FLAGS);
  };
  const body = [];
  for (let i = 0; i < lines; i++) {
    const out = r() < 0.5 ? 'cout' : 'os';
    const ms = Array.from({ length: int(0, 3) }, manip).map(m => ` << ${m}`).join('');
    const v = value();
    const w = r() < 0.5 ? v : value();
    body.push(`    ${out} << "["${ms} << ${v} << "|" << ${w} << "]";`);
    if (out === 'os') body.push('    cout << os.str();', '    os.str("");');
    if (r() < 0.1) body.push(`    ${out}.${pick([`precision(${int(0, 8)})`, `width(${int(0, 9)})`, "fill('#')", "fill(' ')"])};`);
    body.push('    cout << endl;');
  }
  return `#include <iostream>\n#include <iomanip>\n#include <sstream>\n#include <string>\nusing namespace std;\n\nint main() {\n    ostringstream os;\n${body.join('\n')}\n    return 0;\n}\n`;
}

for (const seed of [20261229, 7, 4242]) {
  test(`<iomanip> の操作子の組み合わせ 250 行が g++ と同じ出力（乱数の種 ${seed}）`, () => {
    const src = program(seed, 250);
    const real = runGpp(src);
    assert.equal(real.compileError, null, real.compileError ?? '');
    const mine = Buffer.from(runC(src, { lang: 'cpp', maxSteps: 1e7 }).stdout).toString().split('\n');
    const want = real.stdout.toString().split('\n');
    const stmts = src.split('\n').filter(l => /<< "\["/.test(l));
    const diffs = [];
    want.forEach((w, i) => { if (w !== mine[i] && diffs.length < 8) diffs.push(`${i + 1} 行目 ${stmts[i]?.trim()}\n   g++     : ${w}\n   エンジン: ${mine[i]}`); });
    assert.equal(diffs.length, 0, `\n${diffs.join('\n')}`);
    assert.equal(mine.length, want.length);
  });
}
