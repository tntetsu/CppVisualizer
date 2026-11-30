/**
 * gdb-states.js — 本物の C（gcc + gdb）の、変数の状態の変化の列（tests/tools/trace_states.py を動かす）
 *
 * -ftrivial-auto-var-init=pattern で、値を入れていないローカル変数を 0xFE の並びにする（trace_states.py が ? と読む）。
 * 結果は tests/.cache/ に、ソースと入力のハッシュで残す。
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const ROOT = resolve(new URL('../..', import.meta.url).pathname);
const CACHE = join(ROOT, 'tests/.cache');
const SCRIPT = join(ROOT, 'tests/tools/trace_states.py');
const FLAGS = ['-std=c17', '-O0', '-g', '-w', '-ftrivial-auto-var-init=pattern'];
/** C++（ADR-009）：g++ -std=c++17 で同じように */
const CPP_FLAGS = ['-std=c++17', '-O0', '-g', '-w', '-ftrivial-auto-var-init=pattern'];

/** @returns {Promise<{changes: string[], error: string|null}>} */
export function gdbChanges(source, stdin = '', { cpp = false } = {}) {
  const flags = cpp ? CPP_FLAGS : FLAGS;
  const file = cpp ? 'main.cpp' : 'main.c';
  const key = createHash('sha256').update(readFileSync(SCRIPT)).update('\0').update(flags.join(' ')).update('\0').update(source).update('\0').update(stdin).digest('hex').slice(0, 24);
  mkdirSync(CACHE, { recursive: true });
  const cacheFile = join(CACHE, `gdb-${key}.json`);
  if (existsSync(cacheFile)) return Promise.resolve(JSON.parse(readFileSync(cacheFile, 'utf8')));
  const dir = mkdtempSync(join(tmpdir(), 'cppv-gdb-'));
  writeFileSync(join(dir, file), source);
  writeFileSync(join(dir, 'stdin.txt'), stdin);
  const cc = spawnSync(cpp ? 'g++' : 'gcc', [...flags, '-o', join(dir, 'a.out'), join(dir, file), '-lm'], { encoding: 'utf8' });
  if (cc.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    return Promise.resolve({ changes: [], error: `gcc: ${cc.stderr}` });
  }
  return new Promise((res) => {
    const p = spawn('gdb', ['-batch', '-nx', '-x', SCRIPT, '--args', join(dir, 'a.out')], {
      cwd: dir,
      env: { ...process.env, TRACE_SRC: file, TRACE_STDIN: join(dir, 'stdin.txt'), TRACE_OUT: join(dir, 'out.json') },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', () => {
      let r;
      try { r = JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8')); } catch { r = { changes: [], error: `gdb: ${err}` }; }
      if (!r.error) writeFileSync(cacheFile, JSON.stringify(r));
      rmSync(dir, { recursive: true, force: true });
      res(r);
    });
  });
}
