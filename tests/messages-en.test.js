/**
 * messages-en.test.js — エラーを作る場所で、日本語の説明と英語の文面（gcc など）が対になっているか
 *
 * エンジンのソースから、エラーを作る呼び出しを集め、英語の文面の引数があるかを調べる（JavaVisualizer の messages-en.test.js
 * と同じ考え方）。英語の引数を忘れると、英語表示で日本語のまま出る。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const ENGINE = join(ROOT, 'src/engine');

/** 呼び出しの名前 → 引数の数（最後が英語の文面） */
const CALLS = {
  'new CRuntimeError(': 4,
  'new CCompileError(': 3,
  'new CSyntaxError(': 3,
  'ctx.syntaxError(': 3,
  'this.ctx.syntaxError(': 3,
  'this.syntaxError(': 3,
  'ctx.unsupported(': 3,
  'this.ctx.unsupported(': 3,
  'this.error(': 3,
  'new LexError(': 3,
};

/** src[start] が '(' の直後の位置から、対応する ')' までの、上の階層の引数の数 */
function countArgs(src, start) {
  let depth = 0, n = 1, i = start, empty = true;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      // 文字列を読み飛ばす（テンプレートの ${…} の中の入れ子は浅いものだけ）
      const q = c;
      for (i++; i < src.length && src[i] !== q; i++) {
        if (src[i] === '\\') i++;
        else if (q === '`' && src[i] === '$' && src[i + 1] === '{') {
          let d = 0;
          for (; i < src.length; i++) { if (src[i] === '{') d++; if (src[i] === '}' && --d === 0) break; }
        }
      }
      empty = false;
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (depth === 0) break; depth--; }
    else if (c === ',' && depth === 0) n++;
    else if (!/\s/.test(c)) empty = false;
  }
  return empty ? 0 : n;
}

test('エラーを作る呼び出しに、英語の文面の引数がある', () => {
  const missing = [];
  let checked = 0;
  for (const f of readdirSync(ENGINE).filter(x => x.endsWith('.js'))) {
    const src = readFileSync(join(ENGINE, f), 'utf8');
    for (const [call, want] of Object.entries(CALLS)) {
      let at = -1;
      while ((at = src.indexOf(call, at + 1)) >= 0) {
        if (/[\w.]/.test(src[at - 1] ?? '') && !call.startsWith('this') && !call.startsWith('new')) continue;   // this.ctx.syntaxError を ctx.syntaxError と二重に数えない
        const n = countArgs(src, at + call.length);
        checked++;
        if (n < want) missing.push(`${f}:${src.slice(0, at).split('\n').length}: ${call}…（引数 ${n} 個）`);
      }
    }
  }
  assert.ok(checked > 100, `数えた呼び出しが少なすぎる（${checked}）`);
  assert.deepEqual(missing, []);
});
