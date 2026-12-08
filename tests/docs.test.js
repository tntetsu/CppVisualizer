/**
 * docs.test.js — 文書の約束を機械で調べる（docs/harness-plan.md 2-4）
 *
 * CLAUDE.md・ADR・計画書に文章で書いた約束のうち、機械で確かめられるもの：
 * - 「利用者に見える例」のある ADR には、tests/adr-examples.test.js に同じ番号のテストがある（CLAUDE.md「テスト」）
 * - 開発計画書のフェーズの表で「済み」の Phase には、報告書（docs/phaseN-report.md）がある
 * - CLAUDE.md・docs/ の文書が指す、このリポジトリのファイル（リンク・`…` で書いたパス）が実在する
 * - ハーネスの記録（docs/harness/HAR-*.md）が、索引（docs/harness/README.md）にすべて載っている
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
// 兄弟のリポジトリ（台帳）は、git の本体の作業ツリーの隣で探す。わざと壊す確認（mutation）の一時的な作業ツリー（/tmp の下）から
// ../ で探すと見つからず、台帳を使うテストが飛ばされて、壊したことを見逃す（HAR-030、台帳 XR-014。GoVisualizer の HAR-001 で見つかった）
const PROJECTS = dirname(dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).trim()));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('「利用者に見える例」のある ADR には、同じ番号の例のテストがある', () => {
  const tests = read('tests/adr-examples.test.js');
  const missing = [];
  for (const f of readdirSync(join(ROOT, 'docs/adr')).filter(x => /^ADR-\d+/.test(x))) {
    const n = f.match(/^(ADR-\d+)/)[1];
    if (read(`docs/adr/${f}`).includes('## 利用者に見える例') && !tests.includes(`'${n} 例`)) missing.push(n);
  }
  assert.deepEqual(missing, []);
});

test('開発計画書で「済み」の Phase には、報告書がある', () => {
  const plan = read('docs/development-plan.md');
  const done = [...plan.matchAll(/^\| \*\*(\d+)\. [^|]*\|.*\| \*\*済み/gm)].map(m => m[1]);
  assert.ok(done.length >= 2, `済みの Phase が見つからない（表の形が変わった？）：${done}`);
  for (const n of done) assert.ok(existsSync(join(ROOT, `docs/phase${n}-report.md`)), `docs/phase${n}-report.md がない`);
});

/** 文書の中の、このリポジトリのファイルへの参照（マークダウンのリンクと、`…` で書いたパス） */
function referencedPaths(file, { backticks = true } = {}) {
  const text = read(file);
  const out = [];
  // コード（`[](int x) { … }` などのラムダ式）の中の ](…) はリンクではない
  for (const m of text.replace(/`[^`\n]*`/g, '').matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
    const target = m[1];
    if (/^[a-z]+:/.test(target)) continue;   // URL
    const p = resolve(dirname(join(ROOT, file)), target);
    if (p.startsWith(ROOT + '/')) out.push(p.slice(ROOT.length + 1));
  }
  for (const m of backticks ? text.matchAll(/`((?:\.claude|\.github|scripts|src|tests|docs|samples)\/[A-Za-z0-9_./-]+)`/g) : []) {
    if (/[*<>]|NNN|phaseN|\.local\./.test(m[1])) continue;   // 型（tests/*.test.js・HAR-NNN・phaseN）・手元だけのファイル
    // 直前に兄弟リポジトリの名前があるパスは、そのリポジトリのファイル（「PyVisualizer の `scripts/…`」）
    const before = text.slice(Math.max(0, m.index - 60), m.index);
    if (/(Py|Java|JS)Visualizer|JSInterpreter|BhvVisualizer|agentic-coding-notes|画面（|画面の|作業ブランチ/.test(before)) continue;   // agentic-coding-notes：HAR-022
    out.push(m[1].replace(/\/$/, ''));
  }
  return out;
}

test('CLAUDE.md・docs/ の文書が指す、このリポジトリのファイルが実在する', () => {
  const files = ['CLAUDE.md', 'docs/harness-plan.md', 'docs/handoff.md', 'docs/handoff-history.md', 'docs/sources-of-truth.md',
    ...readdirSync(join(ROOT, 'docs/harness')).map(f => `docs/harness/${f}`),
    ...readdirSync(join(ROOT, 'docs/adr')).map(f => `docs/adr/${f}`),
    ...readdirSync(join(ROOT, 'docs')).filter(f => /^phase\d+-report\.md$/.test(f)).map(f => `docs/${f}`)];
  // 段階 C で作るまでの予定のもの（作ったら、ここから外す）
  const planned = new Set(['tests/format.test.js']);
  // 後で消したファイル（その時の記録・報告書が名前を残す）。消したことを git に入れたものだけ（消し忘れの名前は通さない）
  const removed = new Set([
    'scripts/lib/js-dom-compare.mjs', 'scripts/lib/site-dom-compare.mjs',   // check-siblings.mjs に入れた（HAR-039）
  ].filter(p => !existsSync(join(ROOT, p))));
  // git が無視する場所（tests/.cache など、テストが作るもの）は、取ってきたばかりの作業ツリー（CI）にはまだない。
  // ほかのテストが先に作るかは順番しだいなので、実在を問わない（HAR-039 の追記 2）
  // .gitignore のディレクトリの形（tests/.cache/）は、ない名前には当たらないので、末尾に / を付けた形でも調べる
  const ignored = (p) => [p, `${p}/`].some(q => { try { execFileSync('git', ['-C', ROOT, 'check-ignore', '-q', '--no-index', q]); return true; } catch { return false; } });
  const missing = [];
  for (const f of files) {
    // 引継ぎの文書の古い節は、JavaVisualizer のファイルの対応表を、リポジトリ名なしで並べている（リンクだけ調べる）
    for (const p of referencedPaths(f, { backticks: f !== 'docs/handoff-history.md' })) {
      if (!existsSync(join(ROOT, p)) && !planned.has(p) && !removed.has(p) && !ignored(p)) missing.push(`${f} → ${p}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('ハーネスの記録（HAR）は、すべて索引に載っている', () => {
  const index = read('docs/harness/README.md');
  const missing = readdirSync(join(ROOT, 'docs/harness')).filter(f => /^HAR-\d+/.test(f) && !index.includes(`(${f})`));
  assert.deepEqual(missing, []);
});

// ── 正の文書と写し・引継ぎの大きさ（docs/sources-of-truth.md。HAR-021） ──

test('HAR-021：ADR の写しは、最新の ADR まで反映済みの印がある（ADR を足したら、写しを読んで印を上げる）', () => {
  const latest = Math.max(...readdirSync(join(ROOT, 'docs/adr')).map(f => Number(f.match(/^ADR-(\d+)/)?.[1] ?? 0)));
  const section = read('docs/sources-of-truth.md').split('## 2.')[1].split('\n## ')[0];
  const copies = [...section.matchAll(/^- `([^`]+)`/gm)].map(m => m[1]);
  assert.ok(copies.length >= 8, '写しの一覧が読めない');
  const stale = [];
  for (const f of copies) {
    const m = read(f).match(/<!-- 反映済み: ADR-(\d+) -->/);
    if (!m || Number(m[1]) !== latest) stale.push(`${f}: ${m ? `ADR-${m[1]}` : '印がない'}（最新は ADR-${String(latest).padStart(3, '0')}）`);
  }
  assert.deepEqual(stale, [], 'docs/sources-of-truth.md の 2 節');
});

test('HAR-021：引継ぎは今の状態だけ（「0.」の節が 1 つ・80 行まで）。CLAUDE.md のステータスに経緯を書き足さない', () => {
  const handoff = read('docs/handoff.md');
  assert.equal(handoff.match(/^## 0/gm)?.length, 1, '古い「0. 最新」は docs/handoff-history.md の先頭へ移す');
  assert.ok(handoff.split('\n').length <= 80, `docs/handoff.md が ${handoff.split('\n').length} 行（80 行まで）`);
  const status = read('CLAUDE.md').split('\n').find(l => l.startsWith('**現在のステータス**'));
  assert.ok(status.length <= 600, `CLAUDE.md のステータスが ${status.length} 字（600 字まで。経緯は開発計画書の表に）`);
});

// ── 他のリポジトリに関わる課題の台帳（../agentic-coding-notes/cross-repo/。HAR-016） ──

/** 他のリポジトリ（画面・共通コア・兄弟）に触れる書き方 */
const OTHER_REPO = /画面（|画面の変更|画面の側|JSVisualizer|共通コア|JSInterpreter|PyVisualizer|JavaVisualizer|作業ブランチ|JS 版|Heap の側/;
const LEDGER = join(PROJECTS, 'agentic-coding-notes/cross-repo');
const reportsAndAdrs = () => [
  ...readdirSync(join(ROOT, 'docs')).filter(f => /^phase\d+-report\.md$/.test(f)).map(f => `docs/${f}`),
  ...readdirSync(join(ROOT, 'docs/adr')).filter(f => /^ADR-\d+/.test(f)).map(f => `docs/adr/${f}`),
];

test('報告書・ADR の「残った課題」「影響」で他のリポジトリに触れる行は、台帳の番号（XR-NNN）か「このリポジトリで直す」を書く', () => {
  const missing = [];
  for (const f of reportsAndAdrs()) {
    let section = '';
    read(f).split('\n').forEach((line, i) => {
      if (line.startsWith('## ')) section = line;
      if (!/残った課題|影響/.test(section) || !line.startsWith('- ') || !OTHER_REPO.test(line)) return;
      if (/XR-\d{3}|このリポジトリで直す|変わらない/.test(line)) return;
      missing.push(`${f}:${i + 1}: ${line.slice(0, 60)}…`);
    });
  }
  assert.deepEqual(missing, [], '台帳（../agentic-coding-notes/cross-repo/）に 1 件 1 ファイルで載せ、その番号を書く');
});

test('文書が参照する台帳の番号（XR-NNN）は、台帳にある', { skip: !existsSync(LEDGER) && '台帳が手元にない（CI・ほかの PC）' }, () => {
  const have = new Set(readdirSync(LEDGER).map(f => f.match(/^(XR-\d{3})-/)?.[1]).filter(Boolean));
  const docs = ['CLAUDE.md', ...reportsAndAdrs(), 'docs/handoff.md'];
  const missing = new Set();
  for (const f of docs) for (const [id] of read(f).matchAll(/XR-\d{3}/g)) if (!have.has(id)) missing.add(`${f}: ${id}`);
  assert.deepEqual([...missing], []);
});

test('台帳の一覧（README.md）が、項目のファイルと合っている（古ければ node cross-repo/index.mjs で作り直す）', { skip: !existsSync(join(LEDGER, 'index.mjs')) && '台帳が手元にない（CI・ほかの PC）' }, async () => {
  const { updatedReadme } = await import(join(LEDGER, 'index.mjs'));
  assert.equal(readFileSync(join(LEDGER, 'README.md'), 'utf8'), updatedReadme(LEDGER), '../agentic-coding-notes で node cross-repo/index.mjs を流す');
});
