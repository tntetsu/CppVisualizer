/**
 * precedence.test.js — 演算子の優先順位と結合の向きを、本物の gcc と大量の式で比べる（JavaVisualizer の同名のテストの C 版）
 *
 * `@lezer/cpp` の式の木は C の優先順位と合わない（ADR-001）。式は自前の解析器で読み直しているが、その解析器（と評価器）が
 * 優先順位・結合の向きを誤っていないことを、次の方法で確かめる：
 * 1. 乱数で式の木を作り、C の優先順位の表で「要るかっこだけ」を付けて文字列にする（かっこの少ない、紛らわしい式になる）
 * 2. その式の値を printf する C のプログラムを、本物の gcc とこちらで実行し、結果を比べる
 * 優先順位や結合の向きを誤って読むと、計算結果が変わる（または、本物ではコンパイルできるのに、こちらでは型の誤りになる）。
 * 表そのものが誤っていると、本物の gcc がコンパイルエラーになる（それも検出する）。
 *
 * C では、Java と違って「本物と比べられる式」を選ぶ工夫が要る：
 * - **評価の順序が決まっていない所に、副作用を置かない**。代入・++ は、1 つの式の中で互いに別の変数だけに使い、その変数を
 *   ほかの所で読まない。&&・||・?:・, は左を先に評価する（順序が決まる）ので、その前後には同じ変数の ++ を置いてよい。
 *   関数の呼び出し（f() + g() のどちらが先かは決まっていない）は入れない。i = i++ + 1 の形の未定義動作は、
 *   エンジンが見つけて止めることを tests/sequence.test.js で gcc の警告と比べる
 * - **未定義動作の式（符号付きのあふれ・0 での割り算・シフトの幅・負の数の左シフト）を除く**。2 重に確かめる：
 *   (1) こちらで 1 つずつ実行し、未定義動作で止まった式は捨てる（捨てた数が多すぎたら失敗にする）
 *   (2) 本物の側を -fsanitize=undefined（UBSan）付きでコンパイルし、UBSan が何か報告したら失敗にする
 *   （生成の誤りか、エンジンの未定義動作の検出の漏れ）
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGcc } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const rand = rng(20261126);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];

// C の優先順位（大きいほど強く結び付く）。二項演算子は左結合、条件演算子と代入は右結合
const BIN = {
  '*': 13, '/': 13, '%': 13, '+': 12, '-': 12, '<<': 11, '>>': 11,
  '<': 10, '<=': 10, '>': 10, '>=': 10, '==': 9, '!=': 9, '&': 8, '^': 7, '|': 6, '&&': 5, '||': 4,
};
const POSTFIX = 15, UNARY = 14, COND = 3, ASSIGN = 2, ATOM = 16;

/** 子 c を、強さ need の場所に置くときの文字列（足りなければかっこを付ける） */
const wrap = (c, need) => (c.prec < need ? `(${c.s})` : c.s);

const PRELUDE = `#include <stdio.h>
struct S { int x; int y; };
int main(void) {
    int a = 7, b = -3, c = 12, d = 5, e = -8;
    unsigned u = 5;
    char ch = 'A';
    int arr[4] = {3, -2, 9, 4};
    int *pa = &a, *pb = &b;
    struct S s = {6, -4}, *ps = &s;
`;
const MUT = ['a', 'b', 'c', 'd', 'e'];   // 代入の文で書き換える変数
const RESET = 'a = 7; b = -3; c = 12; d = 5; e = -8;';

/**
 * 値の式。{ s: 文字列, prec: いちばん外の演算子の強さ }
 * vars：使ってよい書き換える側の変数。alias：*pa・pa[0] など、書き換える変数を別名で読むものを使ってよいか
 */
function expr(depth, vars = MUT, alias = true) {
  const r = rand();
  if (depth <= 0 || r < 0.15) return atom(vars, alias);
  if (r < 0.25) {
    const op = pick(['-', '~', '!', '+']);
    return { s: `${op} ${wrap(expr(depth - 1, vars, alias), UNARY)}`, prec: UNARY };   // 「- -a」が「--a」にならないよう空白を入れる
  }
  if (r < 0.3) {
    return { s: `(${pick(['int', 'char', 'short', 'unsigned', 'long'])}) ${wrap(expr(depth - 1, vars, alias), UNARY)}`, prec: UNARY };
  }
  if (r < 0.33) {
    // sizeof は前置の演算子（sizeof a + b は (sizeof a) + b）
    return rand() < 0.5 ? { s: `sizeof ${wrap(atom(vars, alias), UNARY)}`, prec: UNARY } : { s: `sizeof(${pick(['int', 'char', 'long', 'struct S'])})`, prec: UNARY };
  }
  if (r < 0.41) {
    const t = expr(depth - 1, vars, alias), x = expr(depth - 1, vars, alias), y = expr(depth - 1, vars, alias);
    // 条件演算子：条件は || より強いもの、2 つ目は何でも、3 つ目は条件演算子まで（右結合）
    return { s: `${wrap(t, COND + 1)} ? ${x.s} : ${wrap(y, COND)}`, prec: COND };
  }
  const op = pick(Object.keys(BIN));
  const p = BIN[op];
  const x = expr(depth - 1, vars, alias);
  const y = op === '<<' || op === '>>' ? shiftCount() : expr(depth - 1, vars, alias);
  return { s: `${wrap(x, p)} ${op} ${wrap(y, p + 1)}`, prec: p };
}

/**
 * シフトの幅：小さな数（未定義動作を減らす）か、かっこのない小さな足し算・掛け算（a << 1 + 2 は a << (1 + 2)。
 * シフトより + が強いことは、右側に + を置かないと確かめられない）
 */
function shiftCount() {
  const n = () => Math.floor(rand() * 3);
  switch (Math.floor(rand() * 3)) {
    case 0: return { s: String(Math.floor(rand() * 5)), prec: ATOM };
    case 1: return { s: `${n()} + ${n()}`, prec: BIN['+'] };
    default: return { s: `${n()} * ${n()}`, prec: BIN['*'] };
  }
}

function atom(vars, alias) {
  const r = rand();
  if (r < 0.45 && vars.length) return { s: pick(vars), prec: ATOM };
  if (r < 0.65) return { s: String(Math.floor(rand() * 9) + 1), prec: ATOM };
  // 後置の演算子（[]・.・->）と、前置の *（ポインタ）
  const opts = ['arr[1]', 'arr[3]', 's.x', 'ps->y', 'ch', 'u', '*&c'];
  if (alias) opts.push('*pa', 'pa[0]', '*pb');
  const s = pick(opts);
  return { s, prec: s.startsWith('*') ? UNARY : s.includes('[') || s.includes('.') || s.includes('->') ? POSTFIX : ATOM };
}

/**
 * 代入・++ を含む文。1 つの式の中で、書き換える変数は互いに別にし、その変数をほかの所で読まない
 * （&&・||・?:・, の前後は順序が決まるので、同じ変数の ++ を置いてよい）
 */
function assignStmt() {
  const [v, w, x, y] = [...MUT].sort(() => rand() - 0.5);
  const rest = MUT.filter(n => n !== v && n !== w);
  const rhs = expr(2, rest, false);
  switch (Math.floor(rand() * 6)) {
    case 0: return `${v} = ${w} = ${rhs.s};`;
    case 1: return `${v} ${pick(['+=', '-=', '*=', '^=', '|=', '&='])} ${w} ${pick(['+=', '-=', '^='])} ${wrap(rhs, ASSIGN)};`;
    case 2: return `${v} = ${wrap(expr(1, rest, false), COND + 1)} ? ${w} = ${rhs.s} : ${pick(rest)};`;
    case 3: return `${v} = ${w}++ + -${x} - --${y};`;
    case 4: return `${v} = ${w}++ ${pick(['&&', '||'])} ${w}-- ${pick(['&&', '||'])} ${wrap(rhs, BIN['&&'] + 1)};`;
    default: return `${v} = (${w}++, ${w} * 2, ${wrap(rhs, ASSIGN)});`;
  }
}

const N_EXPR = 1000, N_ASSIGN = 200;
const candidates = [
  ...Array.from({ length: N_EXPR }, () => `printf("%lld\\n", (long long)(${expr(4).s}));`),
  ...Array.from({ length: N_ASSIGN }, () => `${RESET} ${assignStmt()} printf("%d %d %d %d %d\\n", a, b, c, d, e);`),
];

const program = (stmts) => `${PRELUDE}${stmts.map(s => `    ${s}\n`).join('')}    return 0;\n}\n`;

/** こちらで 1 つずつ実行し、未定義動作（あふれ・0 での割り算・シフト）で止まる式を捨てる */
const UB_KINDS = new Set(['overflow', 'div-zero']);
const kept = [], dropped = [];
for (const s of candidates) {
  try {
    runC(program([s]));
    kept.push(s);
  } catch (e) {
    if (UB_KINDS.has(e.cause?.kind)) dropped.push(s);
    else kept.push(s);   // コンパイルエラーなど：残して、下の比較で失敗にする（優先順位の読み誤りの疑い）
  }
}

test(`未定義動作で捨てた式は少ない（${dropped.length} / ${candidates.length}）`, () => {
  assert.ok(dropped.length < candidates.length * 0.2, `捨てた式が多すぎる（生成の見直しが要る）：${dropped.slice(0, 3).join(' / ')}`);
});

// 200 文ずつのプログラムに分けて比べる（トレースが大きくなりすぎないように）
for (let i = 0; i < kept.length; i += 200) {
  const chunk = kept.slice(i, i + 200);
  test(`演算子の優先順位と結合の向き：乱数で作った式 ${i + 1}〜${i + chunk.length} 個目の結果が本物の gcc と一致する`, () => {
    const src = program(chunk);
    const real = runGcc(src, '', { flags: ['-fsanitize=undefined', '-fno-sanitize-recover=all'] });
    assert.equal(real.compileError, null, `本物の gcc でコンパイルエラー（優先順位の表の誤り）：${real.compileError}`);
    assert.equal(real.stderr, '', `UBSan が未定義動作を報告した（生成か、エンジンの検出の漏れ）：${real.stderr.split('\n')[0]}`);
    let ours;
    try {
      ours = runC(src, { maxSteps: 5_000_000 });
    } catch (e) {
      assert.fail(`こちらでエラー（${e.line ?? e.cause?.loc?.line} 行目 = ${chunk[(e.line ?? e.cause?.loc?.line) - 11] ?? ''}）：${e.message}`);
    }
    const r = real.stdout.toString().split('\n'), o = Buffer.from(ours.stdout).toString().split('\n');
    for (let k = 0; k < r.length; k++) {
      if (r[k] !== o[k]) assert.fail(`${k + 1} 個目の文で違う：${chunk[k]}\n  本物: ${r[k]}\n  こちら: ${o[k]}`);
    }
    assert.equal(o.length, r.length);
  });
}
