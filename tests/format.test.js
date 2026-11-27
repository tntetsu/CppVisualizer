/**
 * format.test.js — printf の書式を、本物の gcc（glibc）と大量の組み合わせで比べる（JavaVisualizer の tests/format.test.js に当たる）
 *
 * 書式（フラグ・幅・精度・長さの修飾子・変換）と値を乱数で組み合わせた printf の呼び出しを並べたプログラムを作り、
 * gcc とエンジンの両方で実行して、出力を 1 行ずつ比べる。値は文字列リテラル・数のリテラルで書くので、
 * 書式の静的な検査（ADR-004 の Phase 2 の追記）も同時に通る。
 *
 * 小数の値は、乱数のビット列・桁の少ない 10 進数・10 の累乗の境目・丸めの境目（x.xx5）を混ぜ、17 桁の 10 進数で書く
 * （gcc と JS の両方で、同じ double に読まれる）。丸めがちょうど真ん中に当たる値と精度の組も、別の種類として入れる。NaN は除く（エンジンはいつも -nan と書く。下の別のテスト）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGcc } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';

/** 再現できる乱数（xorshift） */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2 ** 32; };
}
const r = rng(20261127);
const pick = (a) => a[Math.floor(r() * a.length)];
const int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));

// ── 値 ──

function doubleValue() {
  const k = r();
  if (k < 0.25) {   // 乱数のビット列（有限の値だけ）
    const dv = new DataView(new ArrayBuffer(8));
    for (;;) {
      dv.setUint32(0, Math.floor(r() * 2 ** 32)); dv.setUint32(4, Math.floor(r() * 2 ** 32));
      const v = dv.getFloat64(0);
      if (Number.isFinite(v)) return v;
    }
  }
  if (k < 0.6) return Number(`${int(0, 10 ** int(1, 6))}e${int(-8, 8)}`) * (r() < 0.3 ? -1 : 1);   // 桁の少ない 10 進数
  if (k < 0.75) return pick([1, 9.999999, 9.9999999, 1.0000001, 5, 0.5]) * 10 ** int(-6, 9);         // 指数の形の境目
  if (k < 0.9) return int(0, 100000) / 1000 + 0.0005;                                                  // 丸めの境目
  return pick([0, -0, 1, -1, 0.1, 1 / 3, 2.5, 0.125, 1e21, 1e-300, 5e-324, 1.7976931348623157e308, Infinity, -Infinity]);
}
const doubleLit = (v) => {
  if (v === Infinity) return '(1.0 / 0.0)';
  if (v === -Infinity) return '(-1.0 / 0.0)';
  if (Object.is(v, -0)) return '-0.0';
  const s = v.toPrecision(17);
  return /[.e]/.test(s) ? s : `${s}.0`;
};

const INT_EDGES = [0, 1, -1, 7, 10, 255, 256, 65535, 65536, 2147483647, -2147483648, 100000, -42];
function intLit(len, unsigned) {
  if (len === 'l' || len === 'll' || len === 'z') {
    const edges = unsigned ? ['0', '1', '18446744073709551615', '4294967296'] : ['0', '-1', '9223372036854775807', '(-9223372036854775807L - 1)', '4294967296'];
    const s = r() < 0.4 ? pick(edges) : String(BigInt(int(-1e9, 1e9)) * BigInt(int(1, 1e6)) * (unsigned ? -1n : 1n)).replace('-', unsigned ? '' : '-');
    const suf = (unsigned || len === 'z' ? 'U' : '') + (len === 'll' ? 'LL' : 'L');
    return s.startsWith('(') ? s.replace('L', suf) : `${s}${suf}`;
  }
  const v = r() < 0.4 ? pick(INT_EDGES) : int(-100000, 100000);
  if (unsigned) return `${v < 0 ? -v : v}U`;
  return v === -2147483648 ? '(-2147483647 - 1)' : String(v);
}

const WORDS = ['', 'a', 'abc', 'hello world', '日本語', 'tab\\tx', '%%d', '0123456789'];

// ── 書式 ──

function spec(kind) {
  const flags = [...new Set(Array.from({ length: int(0, 2) }, () => pick(['-', '+', ' ', '0', '#'])))].join('');
  const width = r() < 0.5 ? String(int(1, 20)) : '';
  const prec = r() < 0.5 ? `.${int(0, 12)}` : '';
  switch (kind) {
    case 'int': {
      const conv = pick(['d', 'i', 'u', 'x', 'X', 'o']);
      const len = pick(['', '', '', 'h', 'hh', 'l', 'll', 'z']);
      if (len === 'z' && 'di'.includes(conv)) return spec(kind);
      const unsigned = !'di'.includes(conv);
      // # は x・X・o だけ（d・i・u では未定義。gcc も警告する）
      const fl = 'xXo'.includes(conv) ? flags : flags.replace('#', '');
      return { fmt: `%${fl}${width}${prec}${len}${conv}`, arg: intLit(len, unsigned) };
    }
    case 'char':
      return { fmt: `%${flags.replace(/[+ 0#]/g, '')}${width}c`, arg: String(int(32, 126)) };
    case 'string':
      return { fmt: `%${flags.replace(/[+ 0#]/g, '')}${width}${prec}s`, arg: `"${pick(WORDS)}"` };
    case 'double': {
      const conv = pick(['f', 'F', 'e', 'E', 'g', 'G']);
      return { fmt: `%${flags}${width}${r() < 0.8 ? prec : ''}${r() < 0.1 ? 'l' : ''}${conv}`, arg: doubleLit(doubleValue()) };
    }
    case 'tie': {
      // ちょうど真ん中の値（(2k+1)/2^m を小数点以下 m-1 桁に丸める）。glibc は偶数への丸め（0.125 → 0.12、0.375 → 0.38）
      const m = int(1, 6), v = (2 * int(0, 3000) + 1) / 2 ** m;
      return { fmt: `%.${m - 1}${pick(['f', 'f', 'e', 'g'])}`, arg: doubleLit(r() < 0.3 ? -v : v) };
    }
    case 'star': {
      const w = int(-12, 12), p = int(-2, 10);
      return pick([
        { fmt: `%*d`, arg: `${w}, ${intLit('', false)}` },
        { fmt: `%.*f`, arg: `${p}, ${doubleLit(doubleValue())}` },
        { fmt: `%*.*e`, arg: `${w}, ${p}, ${doubleLit(doubleValue())}` },
        { fmt: `%-*s`, arg: `${w}, "${pick(WORDS)}"` },
      ]);
    }
  }
}

/** 1 本のプログラム：printf の呼び出しを n 行 */
function program(n) {
  const lines = [];
  for (let i = 0; i < n; i++) {
    const parts = Array.from({ length: int(1, 3) }, () => spec(pick(['int', 'int', 'double', 'double', 'double', 'tie', 'char', 'string', 'star'])));
    lines.push(`    printf("[${parts.map(p => p.fmt).join('|')}]\\n", ${parts.map(p => p.arg).join(', ')});`);
  }
  return { src: `#include <stdio.h>\nint main(void) {\n${lines.join('\n')}\n    return 0;\n}\n`, lines };
}

const PROGRAMS = 6, LINES = 250;

for (let k = 0; k < PROGRAMS; k++) {
  const { src, lines } = program(LINES);
  test(`printf の書式が本物の gcc（glibc）と一致する（${k + 1}／${PROGRAMS}、${LINES} 行）`, () => {
    const real = runGcc(src);
    assert.equal(real.compileError, null, real.compileError);
    const ours = runC(src, { maxSteps: 1_000_000 });
    const a = real.stdout.toString().split('\n'), b = Buffer.from(ours.stdout).toString().split('\n');
    const diffs = [];
    for (let i = 0; i < lines.length; i++) if (a[i] !== b[i]) diffs.push(`${lines[i].trim()}\n      gcc:  ${a[i]}\n      ours: ${b[i]}`);
    assert.deepEqual(diffs.slice(0, 10), [], `${diffs.length} 件の違い（全 ${lines.length} 行）`);
  });
}

test('NaN は -nan と表示する（x86 で計算から生まれる NaN の符号は負。glibc と同じ）', () => {
  const src = '#include <stdio.h>\n#include <math.h>\nint main(void) {\n    double z = 0.0;\n    double m = -1.0;\n'
    + '    printf("%f %e %g %F %5.1f %-6g| %+f\\n", z / z, sqrt(m), log(m), z / z, z / z, z / z, z / z);\n    return 0;\n}\n';
  const expected = runGcc(src).stdout.toString();
  assert.equal(expected, '-nan -nan -nan -NAN  -nan -nan  | -nan\n');
  assert.equal(Buffer.from(runC(src).stdout).toString(), expected);
});

test('NaN の符号：符号を反転した NaN・fabs・NAN は、gcc は nan だがエンジンは -nan（JS の数は NaN の符号を持てない）', () => {
  const src = '#include <stdio.h>\n#include <math.h>\nint main(void) {\n    double z = 0.0;\n    printf("%f %f %f\\n", -(z / z), fabs(z / z), NAN);\n    return 0;\n}\n';
  assert.equal(runGcc(src).stdout.toString(), 'nan nan nan\n');
  assert.equal(Buffer.from(runC(src).stdout).toString(), '-nan -nan -nan\n');
});
