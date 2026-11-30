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
  const key = createHash('sha256').update([...GCC_FLAGS, ...flags].join(' ')).update('\0').update(source).update('\0').update(stdin).digest('hex').slice(0, 24);
  mkdirSync(CACHE, { recursive: true });
  const cacheFile = join(CACHE, `gcc-${key}.json`);
  if (existsSync(cacheFile)) {
    const c = JSON.parse(readFileSync(cacheFile, 'utf8'));
    return { ...c, stdout: Buffer.from(c.stdout, 'base64') };
  }
  const dir = mkdtempSync(join(tmpdir(), 'cppv-'));
  try {
    writeFileSync(join(dir, 'main.c'), source);
    const cc = spawnSync('gcc', [...GCC_FLAGS, ...flags, '-o', join(dir, 'a.out'), join(dir, 'main.c'), '-lm'], { encoding: 'utf8' });
    let result;
    if (cc.status !== 0) {
      result = { compileError: cc.stderr.replaceAll(join(dir, 'main.c'), 'main.c'), stdout: Buffer.alloc(0), stderr: '', exitCode: -1, signal: null };
    } else {
      const r = spawnSync(join(dir, 'a.out'), [], { input: stdin, timeout: 10_000 });
      result = { compileError: null, stdout: r.stdout, stderr: r.stderr.toString().replaceAll(join(dir, 'main.c'), 'main.c'), exitCode: r.status ?? -1, signal: r.signal };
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
 */
export function gccWarnings(source, flags) {
  const key = createHash('sha256').update(['warn-v2', ...GCC_FLAGS, ...flags].join(' ')).update('\0').update(source).digest('hex').slice(0, 24);
  mkdirSync(CACHE, { recursive: true });
  const cacheFile = join(CACHE, `gccw-${key}.json`);
  if (existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'cppv-'));
  try {
    writeFileSync(join(dir, 'main.c'), source);
    const cc = spawnSync('gcc', ['-std=c17', '-fsyntax-only', ...flags, join(dir, 'main.c')], { encoding: 'utf8' });
    const out = [...cc.stderr.matchAll(/main\.c:(\d+):\d+: warning: (.*?)(?: \[-W[\w=-]+\])?$/gm)]
      .map(m => ({ line: Number(m[1]), message: m[2].replace(/[‘’]/g, "'") }));
    writeFileSync(cacheFile, JSON.stringify(out));
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** gcc の最初のエラーの行と文面（"main.c:3:5: error: …"） */
export function firstGccError(stderr) {
  const m = stderr.match(/main\.c:(\d+):(\d+): error: (.*)/);
  return m ? { line: Number(m[1]), message: m[3] } : null;
}

/**
 * gcc の警告を、実際にコンパイルして集める（-Wreturn-type などは -fsyntax-only では出ない）。
 * { line, message, flag }（flag は [-Wparentheses] の parentheses）の列。結果は tests/.cache/ に残す
 */
export function gccCompileWarnings(source, flags = ['-Wall']) {
  const key = createHash('sha256').update(['cwarn-v1', ...GCC_FLAGS, ...flags].join(' ')).update('\0').update(source).digest('hex').slice(0, 24);
  mkdirSync(CACHE, { recursive: true });
  const cacheFile = join(CACHE, `gcccw-${key}.json`);
  if (existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'cppv-'));
  try {
    writeFileSync(join(dir, 'main.c'), source);
    const cc = spawnSync('gcc', ['-std=c17', '-O0', ...flags, '-c', '-o', join(dir, 'main.o'), join(dir, 'main.c')], { encoding: 'utf8' });
    const out = [...cc.stderr.matchAll(/main\.c:(\d+):\d+: warning: (.*?) \[-W([\w-]+)=?\]$/gm)]
      .map(m => ({ line: Number(m[1]), message: m[2].replace(/[‘’]/g, "'"), flag: m[3] }));
    writeFileSync(cacheFile, JSON.stringify(out));
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
