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
 * @returns {{ compileError: string|null, stdout: Buffer, exitCode: number, signal: string|null }}
 */
export function runGcc(source, stdin = '') {
  const key = createHash('sha256').update(GCC_FLAGS.join(' ')).update('\0').update(source).update('\0').update(stdin).digest('hex').slice(0, 24);
  mkdirSync(CACHE, { recursive: true });
  const cacheFile = join(CACHE, `gcc-${key}.json`);
  if (existsSync(cacheFile)) {
    const c = JSON.parse(readFileSync(cacheFile, 'utf8'));
    return { ...c, stdout: Buffer.from(c.stdout, 'base64') };
  }
  const dir = mkdtempSync(join(tmpdir(), 'cppv-'));
  try {
    writeFileSync(join(dir, 'main.c'), source);
    const cc = spawnSync('gcc', [...GCC_FLAGS, '-o', join(dir, 'a.out'), join(dir, 'main.c'), '-lm'], { encoding: 'utf8' });
    let result;
    if (cc.status !== 0) {
      result = { compileError: cc.stderr.replaceAll(join(dir, 'main.c'), 'main.c'), stdout: Buffer.alloc(0), exitCode: -1, signal: null };
    } else {
      const r = spawnSync(join(dir, 'a.out'), [], { input: stdin, timeout: 10_000 });
      result = { compileError: null, stdout: r.stdout, exitCode: r.status ?? -1, signal: r.signal };
    }
    writeFileSync(cacheFile, JSON.stringify({ ...result, stdout: result.stdout.toString('base64') }));
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** gcc の最初のエラーの行と文面（"main.c:3:5: error: …"） */
export function firstGccError(stderr) {
  const m = stderr.match(/main\.c:(\d+):(\d+): error: (.*)/);
  return m ? { line: Number(m[1]), message: m[3] } : null;
}
