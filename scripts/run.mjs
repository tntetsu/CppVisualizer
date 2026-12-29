/**
 * run.mjs — C・C++ のファイルを実行し、出力を表示する。インタープリター単体の CLI（c-interpreter-cli.mjs・
 * cpp-interpreter-cli.mjs）の元（ADR-028）
 *
 *   node scripts/run.mjs main.c [入力のファイル] [--stdin 入力のファイル] [--lang en|ja] [--max-steps N] [--trace out.json] [--no-env]
 *
 * 公開用の層（src/lib/c-interpreter.js・cpp-interpreter.js）の run() を使う。scripts/build-lib.mjs が、ライブラリを中に含めた 1 ファイルにする。
 * - 言語：配布の CLI は名前で決まる（c-interpreter-cli は C、cpp-interpreter-cli は C++。ファイルの拡張子は見ない）。
 *   ソースから動かすときは拡張子で決める（.cpp・.cc・.cxx は C++、ほかは C）
 * - 標準出力にプログラムの出力、標準エラーにエラー・注意・解放し忘れとイベントの数を出す
 * - エラーは gcc の形（main.c:3:14: error: expected ';' before '}' token）。未定義動作は UBSan の形
 *   （main.c:5:20: runtime error: …）、捕まえられなかった C++ の例外は g++ のプログラムと同じ terminate called … の 2 行、
 *   成り立たなかった assert は glibc に近い形（main.c:4: Assertion `n > 0' failed.）
 * - 入力のファイルは scanf・cin が読む（第 2 引数か --stdin）。省いても main.c と同じ名前の main.stdin があれば読む
 * - --lang：エラーメッセージ・注意の言語（既定 en。ja は初学者向けの日本語の説明）
 * - --max-steps：記録するイベントの数の上限（既定 2,000,000）
 * - --trace：トレースを JSON（traceToJSON の形）でファイルに書く。--no-env で各イベントの変数と型を省く
 * - 終了コード：正常に終わったらプログラムと同じ（main の戻り値・exit の引数）、誤り・上限で 1、使い方の誤りで 2
 */
import * as C from '../src/lib/c-interpreter.js';
import * as Cpp from '../src/lib/cpp-interpreter.js';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

/* global __CLI_LANGUAGE__ */
/** 配布の CLI の言語（build-lib.mjs が埋める）。ソースから動かすときは null（拡張子で決める） */
const FIXED = typeof __CLI_LANGUAGE__ !== 'undefined' ? __CLI_LANGUAGE__ : null;
const NAME = FIXED ? `${FIXED}-interpreter` : 'run.mjs';
const USAGE = `usage: ${NAME} main.${FIXED === 'cpp' ? 'cpp' : 'c'} [stdin-file] [--stdin file] [--lang en|ja] [--max-steps N] [--trace out.json] [--no-env]`;

/**
 * 引数を読む
 * @param {string[]} argv
 */
function parseArgs(argv) {
  const opts = { lang: 'en', maxSteps: 2_000_000, trace: null, env: true, files: [], stdin: null, version: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--lang') opts.lang = argv[++i];
    else if (a === '--max-steps') opts.maxSteps = Number(argv[++i]);
    else if (a === '--trace') opts.trace = argv[++i];
    else if (a === '--stdin') opts.stdin = argv[++i];
    else if (a === '--no-env') opts.env = false;
    else if (a === '--version') opts.version = true;
    else if (a.startsWith('--')) return { error: `unknown option: ${a}` };
    else opts.files.push(a);
  }
  if (opts.version) return opts;
  if (!opts.files[0]) return { error: 'no program file' };
  if (!['en', 'ja'].includes(opts.lang)) return { error: `--lang must be en or ja: ${opts.lang}` };
  if (!Number.isInteger(opts.maxSteps) || opts.maxSteps <= 0) return { error: '--max-steps must be a positive integer' };
  if (opts.trace === undefined) return { error: '--trace needs a file name' };
  if (opts.stdin === undefined) return { error: '--stdin needs a file name' };
  return opts;
}

/** エラーの表示（英語は gcc・UBSan・g++ のプログラムの形、日本語は説明に行番号） */
function errorText(r, file, lang) {
  const e = r.error;
  const at = `${basename(file)}:${e.line}${e.column ? `:${e.column}` : ''}`;
  if (r.status === 'syntax-error') {
    if (lang === 'ja') return `${e.type === 'CompileError' ? 'コンパイルエラー' : '構文エラー'}（${e.line}行目）: ${e.message}`;
    return `${at}: error: ${e.message}`;
  }
  if (r.status === 'runtime-error') {
    if (lang === 'ja') return `実行時エラー（${e.line}行目）: ${e.message}`;
    if (e.type?.startsWith('UndefinedBehavior:') || e.type === 'StackOverflow') return `${at}: runtime error: ${e.message}`;
    if (e.type === 'Unsupported') return `${at}: error: ${e.message}`;
    if (e.type === 'AssertionFailed') return `${basename(file)}:${e.line}: ${e.message}`;   // assert（ADR-051）：glibc の「main.c:4: half: Assertion `…' failed.」から関数の名前を除いた形
    return `terminate called after throwing an instance of '${e.type}'${e.message !== null ? `\n  what():  ${e.message}` : ''}${e.line ? ` (line ${e.line})` : ''}`;
  }
  return e.message;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.error) {
    console.error(`${opts.error}\n${USAGE}`);
    process.exit(2);
  }
  if (opts.version) {
    console.log(C.VERSION);
    return;
  }
  const [file, stdinArg] = opts.files;
  if (!existsSync(file)) {
    console.error(`no such file: ${file}\n${USAGE}`);
    process.exit(2);
  }
  const lib = (FIXED ?? (/\.(cpp|cc|cxx)$/.test(file) ? 'cpp' : 'c')) === 'cpp' ? Cpp : C;
  const src = readFileSync(file, 'utf8');
  const stdinFile = opts.stdin ?? stdinArg ?? file.replace(/\.(c|cpp|cc|cxx)$/, '.stdin');
  if ((opts.stdin ?? stdinArg) && !existsSync(stdinFile)) {
    console.error(`no such file: ${stdinFile}\n${USAGE}`);
    process.exit(2);
  }
  const stdin = existsSync(stdinFile) && stdinFile !== file ? readFileSync(stdinFile, 'utf8') : '';
  const r = lib.run(src, { maxSteps: opts.maxSteps, stdin, lang: opts.lang });
  for (const l of r.output) process.stdout.write(l + '\n');
  if (opts.trace) {
    writeFileSync(opts.trace, JSON.stringify({ version: lib.VERSION, language: lib.BUILD.language, status: r.status, output: r.output, error: r.error,
      exitCode: r.exitCode, leaks: r.leaks, trace: lib.traceToJSON(r.trace, { env: opts.env }) }));
  }
  // 注意（gcc の警告）と解放し忘れ（LeakSanitizer に寄せた文面）は、本物と同じく標準エラーへ
  for (const l of r.consoleLogs) if (l.level === 'warn') console.error(l.text);
  if (r.error) console.error(errorText(r, file, opts.lang));
  console.error(`[trace ${r.trace.length}]`);
  process.exitCode = r.status === 'ok' ? r.exitCode : 1;
}

main();
