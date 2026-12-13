/**
 * gcc-oracle.js — 本物の gcc でコンパイル・実行した結果（比較テストの正解）
 *
 * gcc -std=c17 -O0 -g でコンパイルし、標準出力（バイト）と終了コードを返す。
 * 入力（scanf）は同じ名前の .stdin を渡す。結果は tests/.cache/ に、オプション・ソース・入力のハッシュで残す。
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const ROOT = resolve(new URL('../..', import.meta.url).pathname);
const CACHE = join(ROOT, 'tests/.cache');
export const GCC_FLAGS = ['-std=c17', '-O0', '-g', '-w'];

/**
 * @param {string} source
 * @param {string} [stdin]
 * @param {{ flags?: string[] }} [opts] flags：足すオプション（['-fsanitize=undefined'] など）
 * @returns {{ compileError: string|null, stdout: Buffer, stderr: string, exitCode: number, signal: string|null }}
 */
export function runGcc(source, stdin = '', { flags = [] } = {}) {
  return compileAndRun('gcc', GCC_FLAGS, 'main.c', source, stdin, flags);
}

/** C++ の比べる相手（ADR-009）。g++ -std=c++17 -O0 -g */
export const GPP_FLAGS = ['-std=c++17', '-O0', '-g', '-w'];

/** 本物の g++ でコンパイル・実行した結果（runGcc と同じ形。ファイル名は main.cpp） */
export function runGpp(source, stdin = '', { flags = [] } = {}) {
  return compileAndRun('g++', GPP_FLAGS, 'main.cpp', source, stdin, flags);
}

function compileAndRun(cc, baseFlags, file, source, stdin, flags) {
  const key = createHash('sha256').update([cc, ...baseFlags, ...flags].join(' ')).update('\0').update(source).update('\0').update(stdin).digest('hex').slice(0, 24);
  mkdirSync(CACHE, { recursive: true });
  // gcc の鍵は、以前と同じ（キャッシュを捨てないように、コンパイラの名前を鍵に入れない）
  const cacheFile = join(CACHE, cc === 'gcc'
    ? `gcc-${createHash('sha256').update([...baseFlags, ...flags].join(' ')).update('\0').update(source).update('\0').update(stdin).digest('hex').slice(0, 24)}.json`
    : `gpp-${key}.json`);
  if (existsSync(cacheFile)) {
    const c = JSON.parse(readFileSync(cacheFile, 'utf8'));
    return { ...c, stdout: Buffer.from(c.stdout, 'base64') };
  }
  const dir = mkdtempSync(join(tmpdir(), 'cppv-'));
  try {
    writeFileSync(join(dir, file), source);
    const c = spawnSync(cc, [...baseFlags, ...flags, '-o', join(dir, 'a.out'), join(dir, file), '-lm'], { encoding: 'utf8' });
    let result;
    if (c.status !== 0) {
      result = { compileError: c.stderr.replaceAll(join(dir, file), file), stdout: Buffer.alloc(0), stderr: '', exitCode: -1, signal: null };
    } else {
      const r = spawnSync(join(dir, 'a.out'), [], { input: stdin, timeout: 10_000 });
      result = { compileError: null, stdout: r.stdout, stderr: r.stderr.toString().replaceAll(join(dir, file), file), exitCode: r.status ?? -1, signal: r.signal };
    }
    writeFileSync(cacheFile, JSON.stringify({ ...result, stdout: result.stdout.toString('base64') }));
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * gcc の警告（コンパイルだけ。-fsyntax-only）。{ line, message } の列（末尾の [-Wformat=] などは取り除く）。結果は tests/.cache/ に残す
 * （取り出し方を変えたら、キャッシュの鍵の 'warn-v2' を上げる）
 * @param {string[]} flags 警告を出すオプション（['-Wsequence-point'] など）
 * @param {{ compile?: boolean, cpp?: boolean }} [opts] compile：-fsyntax-only でなく、目的のファイルまで作る（<stdarg.h> の va_start・va_arg の
 *   警告は、組み込みの関数を展開するときにだけ出る。ADR-031）。cpp：g++ の -std=c++17 で（ADR-032）
 */
export function gccWarnings(source, flags, { compile = false, cpp = false } = {}) {
  // g++ のときは鍵の頭を変える（gcc の鍵は以前のまま）
  const key = createHash('sha256').update([cpp ? 'cppwarn-v2' : 'warn-v2', ...GCC_FLAGS, ...flags, ...(compile ? ['-c'] : [])].join(' ')).update('\0').update(source).digest('hex').slice(0, 24);
  mkdirSync(CACHE, { recursive: true });
  const cacheFile = join(CACHE, `gccw-${key}.json`);
  if (existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'cppv-'));
  try {
    const file = cpp ? 'main.cpp' : 'main.c';
    writeFileSync(join(dir, file), source);
    const cc = spawnSync(cpp ? 'g++' : 'gcc', [cpp ? '-std=c++17' : '-std=c17', ...(compile ? ['-c', '-o', join(dir, 'main.o')] : ['-fsyntax-only']), ...flags, join(dir, file)], { encoding: 'utf8' });
    const out = [...cc.stderr.matchAll(/main\.c(?:pp)?:(\d+):\d+: warning: (.*?)(?: \[-W[\w=-]+\])?$/gm)]
      .map(m => ({ line: Number(m[1]), message: m[2].replace(/[‘’]/g, "'") }));
    writeFileSync(cacheFile, JSON.stringify(out));
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** gcc の最初のエラーの行と文面（"main.c:3:5: error: …"） */
export function firstGccError(stderr) {
  // 最初のエラーが標準ライブラリのヘッダーの中なら（priority_queue<Node> の operator< がないなど。ADR-036）、
  // 行はその前の「main.cpp:行:桁:   required from here」（利用者のプログラムの中で、そのテンプレートを使った所）
  const lines = stderr.split('\n');
  let from = null;
  for (const l of lines) {
    const m = l.match(/^(\S+?):(\d+):(\d+): error: (.*)/);
    if (m) {
      if (/(^|\/)main\.c(pp)?$/.test(m[1])) return { line: Number(m[2]), message: m[4] };
      if (from) return { line: from, message: m[4] };
      continue;
    }
    const r = l.match(/^(?:\S*\/)?main\.c(?:pp)?:(\d+):\d+:\s+required from here/);
    if (r) from = Number(r[1]);
  }
  return null;
}

/**
 * gcc の警告を、実際にコンパイルして集める（-Wreturn-type などは -fsyntax-only では出ない）。
 * { line, message, flag }（flag は [-Wparentheses] の parentheses）の列。結果は tests/.cache/ に残す
 */
export function gccCompileWarnings(source, flags = ['-Wall'], { cpp = false } = {}) {
  // g++（C++。ADR-009）のときは、鍵の頭と、コンパイラ・規格・ファイル名を変える（gcc の鍵は以前のまま）
  const key = createHash('sha256').update([cpp ? 'cppwarn-v1' : 'cwarn-v1', ...GCC_FLAGS, ...flags].join(' ')).update('\0').update(source).digest('hex').slice(0, 24);
  mkdirSync(CACHE, { recursive: true });
  const cacheFile = join(CACHE, `gcccw-${key}.json`);
  if (existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'cppv-'));
  const file = cpp ? 'main.cpp' : 'main.c';
  try {
    writeFileSync(join(dir, file), source);
    const cc = spawnSync(cpp ? 'g++' : 'gcc', [cpp ? '-std=c++17' : '-std=c17', '-O0', ...flags, '-c', '-o', join(dir, 'main.o'), join(dir, file)], { encoding: 'utf8' });
    const out = [...cc.stderr.matchAll(/main\.c(?:pp)?:(\d+):\d+: warning: (.*?) \[-W([\w-]+)=?\]$/gm)]
      .map(m => ({ line: Number(m[1]), message: m[2].replace(/[‘’]/g, "'"), flag: m[3] }));
    writeFileSync(cacheFile, JSON.stringify(out));
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
