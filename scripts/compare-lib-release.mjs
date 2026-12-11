/**
 * compare-lib-release.mjs — 前に Release に出した配布物と今のソースで、トレースを比べる（ADR-028 決定 9。
 * PyVisualizer の library-plan.md 7.1 節の 2。JavaVisualizer の 0.1.1 の形）
 *
 *   node scripts/compare-lib-release.mjs                        # いちばん新しい Release の版と比べる（gh で取ってくる）
 *   node scripts/compare-lib-release.mjs --base 0.1.0           # 版を指定する
 *   node scripts/compare-lib-release.mjs --base <dir>           # 手元の配布物（dir の中の c-interpreter*.js・cpp-interpreter*.js）と比べる
 *
 * 全部の題材とテストのプログラム（samples/・tests/cases/・tests/cpp-cases/）を、C のものは C のライブラリ、C++ のものは
 * C++ のライブラリで、英語と日本語で実行し、結果の状態・出力・エラー・終了コード・解放し忘れ・イベントの数・humanStep の止まる所・
 * traceToJSON の形のトレースを比べる。違いがあれば、新しい版を出すときに PATCH（形が変わったら MINOR）を上げ、
 * docs/library.md の「変更の記録」に違いを書く。違いがあれば終了コード 1。
 * 比べるのは約束した形（traceToJSON）なので、エンジンの内部の表現が変わっただけでは違いにならない。
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as currentC from '../src/lib/c-interpreter.js';
import * as currentCpp from '../src/lib/cpp-interpreter.js';
import { programs } from './compare-traces.mjs';
import { downloadRelease, releasedVersions } from './lib-releases.mjs';

/** 1 つのプログラムの結果を、比べる形にまとめる */
export function summarize(lib, { src, stdin }, lang) {
  const r = lib.run(src, { stdin, lang });
  const dbg = lib.createDebugger(r);
  const stops = [];
  for (dbg.humanStep(); !dbg.isDone(); dbg.humanStep()) stops.push(dbg.cursor);
  return {
    status: r.status,
    output: r.output,
    error: r.error,
    exitCode: r.exitCode,
    leaks: r.leaks,
    events: r.trace.length,
    stops,
    trace: traceHash(lib, r.trace),
  };
}

/**
 * traceToJSON の形のトレースのハッシュ。イベントごとに足す（traceToJSON はイベントごとに書くので、まとめて書いたのと同じ。
 * 大きいトレースは 1 本の文字列にすると JS の文字列の上限を超える。PyVisualizer の道具は台帳 XR-058）
 */
export function traceHash(lib, trace) {
  const h = createHash('sha256');
  for (const ev of trace) h.update(JSON.stringify(lib.traceToJSON([ev])[0]) + '\n');
  return h.digest('hex').slice(0, 16);
}

/**
 * 2 組の配布物（またはソース）で、全部のプログラムを比べる。違いの一覧を返す
 * @param {{c: object, cpp: object}} base
 * @param {{c: object, cpp: object}} now
 */
export function compareLibs(base, now, list = programs()) {
  const diffs = [];
  for (const p of list) {
    for (const lang of ['en', 'ja']) {
      const a = summarize(base[p.lang], p, lang);
      const b = summarize(now[p.lang], p, lang);
      const fields = Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      if (fields.length) diffs.push({ name: `${p.name} (${lang})`, fields, before: a, after: b });
    }
  }
  return diffs;
}

/** dir の中の配布物（版の付いたものでも付いていないものでも） */
function libsIn(dir) {
  const files = readdirSync(dir);
  const pick = (l) => {
    const f = files.find(x => new RegExp(`^${l}-interpreter(-\\d+\\.\\d+\\.\\d+)?\\.js$`).test(x));
    if (!f) throw new Error(`${dir} に ${l}-interpreter*.js がない`);
    return join(dir, f);
  };
  return { c: pick('c'), cpp: pick('cpp') };
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--base');
  const baseArg = i >= 0 ? args[i + 1] : null;
  let tmp = null;
  let files;
  if (!baseArg || /^\d+\.\d+\.\d+$/.test(baseArg)) {
    const version = baseArg ?? releasedVersions()[0];
    if (!version) {
      console.log('Release に出した版がまだない（比べる相手がない）');
      return;
    }
    tmp = mkdtempSync(join(tmpdir(), 'cppi-release-'));
    files = downloadRelease(version, tmp);
  } else {
    files = libsIn(resolve(baseArg));
  }
  try {
    const base = { c: await import(pathToFileURL(files.c).href), cpp: await import(pathToFileURL(files.cpp).href) };
    console.log(`前：${base.c.VERSION}（${files.c}・${files.cpp}）／ 後：今のソース（${currentC.VERSION}）`);
    const diffs = compareLibs(base, { c: currentC, cpp: currentCpp });
    for (const d of diffs) {
      console.log(`✗ ${d.name}：${d.fields.join('・')} が違う`);
      if (d.fields.includes('output')) console.log(`    前：${JSON.stringify(d.before.output).slice(0, 200)}\n    後：${JSON.stringify(d.after.output).slice(0, 200)}`);
      if (d.fields.includes('error')) console.log(`    前：${JSON.stringify(d.before.error)}\n    後：${JSON.stringify(d.after.error)}`);
      if (d.fields.includes('stops')) console.log(`    止まる所の数：${d.before.stops.length} → ${d.after.stops.length}`);
      if (d.fields.includes('events')) console.log(`    イベントの数：${d.before.events} → ${d.after.events}`);
    }
    const total = programs().length * 2;
    console.log(diffs.length ? `${diffs.length} 件が違う（全 ${total} 件）。新しい版を出すなら、docs/library.md の変更の記録に書く` : `${total} 件すべて同じ`);
    process.exitCode = diffs.length ? 1 : 0;
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) await main();
