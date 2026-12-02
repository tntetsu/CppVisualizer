/**
 * compare-traces.mjs — 全サンプル・全テストケースのトレース・出力・エラーを記録し、前の記録と比べる（ADR-016）
 *
 *   node scripts/compare-traces.mjs --save 記録.json     # 今のエンジンで記録する
 *   node scripts/compare-traces.mjs --check 記録.json    # 今のエンジンの結果を、記録と比べる（違えば終了コード 1）
 *
 * 評価器の形を変える（ジェネレーター＋トランポリン。ADR-016）ときに、前と後でトレースが同じことを確かめる道具。
 * トレースはイベントごとに、1 つのイベントの中の同一性の形（同じ物が同じ写しか）まで含めて文字列にし、ハッシュで比べる
 * （GoVisualizer の tests/tools/trace-serialize.js を写した。C の値は CChar などのクラスの物なので、中身も書く）。
 * 違ったら、最初に違ったイベントの番号を出す。
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runC } from '../src/engine/c-debugger.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);

/** 1 つのイベントを、中の同一性の形まで含めて文字列にする */
export function serializeEvent(ev) {
  const ids = new Map();
  const out = (v) => {
    if (v === undefined) return 'u';
    if (typeof v === 'bigint') return `${v}n`;
    if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v);
    if (typeof v === 'function') return `F:${v.name}`;
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (ids.has(v)) return `@${ids.get(v)}`;
    ids.set(v, ids.size);
    const proto = Object.getPrototypeOf(v);
    const tag = Array.isArray(v) ? 'A' : proto === Object.prototype || proto === null ? 'O' : (proto?.constructor?.name ?? 'N');
    // スコープ（ポインタが指す変数の場所が持つ）は、中に入らず同じ物かだけを書く（中身は評価器の内部。変数の表のクラスも変わりうる）
    if (v.bindings instanceof Map && 'parent' in v) return `Scope#${ids.get(v)}`;
    if (v instanceof Map) return `${tag}#${ids.get(v)}{${[...v].map(([k, x]) => `${out(k)}=>${out(x)}`).join(',')}}`;
    if (ArrayBuffer.isView(v)) return `${tag}#${ids.get(v)}[${Array.from(v).join(',')}]`;
    return `${tag}#${ids.get(v)}{${Object.keys(v).map(k => `${k}:${out(v[k])}`).join(',')}}`;
  };
  return out(ev);
}

/** トレース全体のハッシュ（イベントごとのハッシュの列も返す。違った所を探すため） */
function traceHashes(trace) {
  const all = createHash('sha256');
  const each = [];
  for (const ev of trace) {
    const h = createHash('sha256').update(serializeEvent(ev)).digest('hex').slice(0, 16);
    each.push(h);
    all.update(h);
  }
  return { hash: all.digest('hex').slice(0, 24), each };
}

export function programs() {
  const list = [];
  for (const dir of ['samples/c', 'samples/cpp', 'tests/cases', 'tests/cpp-cases']) {
    const abs = join(ROOT, dir);
    if (!existsSync(abs)) continue;
    for (const f of readdirSync(abs).sort()) {
      if (!/\.(c|cpp)$/.test(f)) continue;
      const stdinFile = join(abs, f.replace(/\.(c|cpp)$/, '.stdin'));
      list.push({ name: `${dir}/${f}`, src: readFileSync(join(abs, f), 'utf8'), lang: f.endsWith('.cpp') ? 'cpp' : 'c', stdin: existsSync(stdinFile) ? readFileSync(stdinFile, 'utf8') : '' });
    }
  }
  return list;
}

function runOne({ src, lang, stdin }) {
  try {
    const r = runC(src, { lang, stdin });
    const { hash, each } = traceHashes(r.trace);
    return { ok: true, events: r.trace.length, hash, each, stdout: Buffer.from(r.stdout).toString('base64'), exitCode: r.exitCode, leaks: JSON.stringify(r.leaks), logs: JSON.stringify(r.consoleLogs) };
  } catch (e) {
    const trace = e.partialTrace ?? [];
    const { hash, each } = traceHashes(trace);
    return { ok: false, events: trace.length, hash, each, error: `${e.constructor.name}: ${e.message}`, kind: e.cause?.kind ?? e.kind ?? null, stdout: e.stdout ? Buffer.from(e.stdout).toString('base64') : null, logs: JSON.stringify(e.consoleLogs ?? null) };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) main();

function main() {
const [mode, file] = process.argv.slice(2);
if (!['--save', '--check'].includes(mode) || !file) {
  console.error('使い方：node scripts/compare-traces.mjs --save|--check 記録.json');
  process.exit(2);
}
const results = {};
for (const p of programs()) results[p.name] = runOne(p);
if (mode === '--save') {
  writeFileSync(file, JSON.stringify(results));
  console.log(`${Object.keys(results).length} 本を記録した（${file}）`);
} else {
  const base = JSON.parse(readFileSync(file, 'utf8'));
  let diff = 0;
  for (const [name, b] of Object.entries(base)) {
    const r = results[name];
    if (!r) { console.log(`✗ ${name}：今はない`); diff++; continue; }
    const fields = ['ok', 'events', 'hash', 'stdout', 'exitCode', 'leaks', 'logs', 'error', 'kind'].filter(k => JSON.stringify(b[k]) !== JSON.stringify(r[k]));
    if (!fields.length) continue;
    diff++;
    const at = b.each.findIndex((h, i) => h !== r.each[i]);
    console.log(`✗ ${name}：${fields.join('・')} が違う${at >= 0 ? `（最初に違うイベント ${at}）` : ''}${fields.includes('error') ? `\n    前：${b.error}\n    後：${r.error}` : ''}`);
  }
  console.log(diff ? `${diff} 本が違う（全 ${Object.keys(base).length} 本）` : `${Object.keys(base).length} 本すべて、トレース・出力・エラーが同じ`);
  process.exitCode = diff ? 1 : 0;
}
}
