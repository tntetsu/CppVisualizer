/**
 * siblings.test.js — 画面の比べ（scripts/check-siblings.mjs）の、認めた違いの一覧との照らし合わせ（HAR-039。JSInterpreter の HAR-005 を写し戻した。台帳 XR-038）
 *
 * - 違いがあっても、すべてが一覧に載っていれば通す。一覧は前と後の表示のハッシュなので、認めた違いに別の変化が混ざれば通さない
 * - 一覧は比べる相手（タグ）ごと。相手が違う一覧は使わない
 * - 前のタグにない（新しく足した）サンプルは比べず、今の画面でページのエラーがないことだけを確かめる
 * - 印の対象は、画面のソースに加えて、JS のエンジンと一覧（エンジンを変えても、一覧を書き換えても、印は古くなる）
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { acceptAll, addedOk, diffScenes, judge, parseArgs, sha, splitSamples, staleSiblingDirs } from '../scripts/lib/siblings.mjs';
import { JS_ENGINE, TARGETS, hashOf } from '../scripts/harness-stamp.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const LANGS = ['js', 'py', 'java', 'c', 'cpp', 'go'];
const before = { 'start|state': 'a', 'start|code': 'same', pageerrors: '' };
const after = { 'start|state': 'b', 'start|code': 'same', pageerrors: '', 'end|memory': 'new' };

test('HAR-039：違う場面は、前と後の表示のハッシュで並べる（ない場面は null）', () => {
  assert.deepEqual(diffScenes(before, after), [
    { scene: 'end|memory', before: null, after: sha('new') },
    { scene: 'start|state', before: sha('a'), after: sha('b') },
  ]);
  assert.deepEqual(diffScenes(before, before), []);
});

test('HAR-039：認めた違いだけなら通し、別の変化が混ざれば通さない', () => {
  const diffs = diffScenes(before, after);
  const list = acceptAll(null, 'tag-1', 'js|sample:x', diffs, 'ADR-106');
  assert.deepEqual(judge('js|sample:x', diffs, list, 'tag-1').unaccepted, []);
  // 後の表示がさらに変わった
  const more = diffScenes(before, { ...after, 'start|state': 'c' });
  assert.deepEqual(judge('js|sample:x', more, list, 'tag-1').unaccepted.map(d => d.scene), ['start|state']);
  // 新しい場面が違う
  const extra = diffScenes(before, { ...after, 'end|code': 'x' });
  assert.deepEqual(judge('js|sample:x', extra, list, 'tag-1').unaccepted.map(d => d.scene), ['end|code']);
  // 別の題材・別の相手・理由のない一覧では通さない
  assert.equal(judge('js|sample:y', diffs, list, 'tag-1').unaccepted.length, 2);
  assert.equal(judge('js|sample:x', diffs, list, 'tag-2').unaccepted.length, 2);
  const noWhy = structuredClone(list);
  noWhy.entries['js|sample:x'].why = '';
  assert.equal(judge('js|sample:x', diffs, noWhy, 'tag-1').unaccepted.length, 2);
  // 一覧がないとき、違いはすべて認めていない
  assert.equal(judge('c|01_hello', diffs, null, 'tag-1').unaccepted.length, 2);
});

test('HAR-039：一覧に入れる：相手が違う一覧は捨てる・違いのなくなった題材は消す・理由は要る', () => {
  const diffs = diffScenes(before, after);
  const list = acceptAll(null, 'tag-1', 'go|12_closure', diffs, 'ADR-106 の決定 13');
  assert.deepEqual(Object.keys(list.entries), ['go|12_closure']);
  assert.deepEqual(Object.keys(acceptAll(list, 'tag-2', 'c|40_ptr', diffs, 'x').entries), ['c|40_ptr']);
  assert.deepEqual(acceptAll(list, 'tag-1', 'go|12_closure', [], 'x').entries, {});
  assert.throws(() => acceptAll(list, 'tag-1', 'go|x', diffs, ''), /理由/);
  assert.equal(list.entries['go|12_closure'].scenes['start|state'].after, sha('b'));
});

test('HAR-039：引数：--all・--only・--accept <言語>=<理由>。知らない言語・引数は誤り', () => {
  assert.deepEqual(parseArgs(['--base', 't', '--only', 'js,cpp', '--accept', 'js=ADR-106'], LANGS),
    { base: 't', only: ['js', 'cpp'], all: false, accept: { js: 'ADR-106' } });
  assert.deepEqual(parseArgs(['--all'], LANGS), { base: null, only: null, all: true, accept: {} });
  assert.throws(() => parseArgs(['--all', '--only', 'js'], LANGS), /一緒に/);
  assert.throws(() => parseArgs(['--accept', 'js='], LANGS), /言語/);
  assert.throws(() => parseArgs(['--accept', 'ruby=x'], LANGS), /どれか/);
  assert.throws(() => parseArgs(['--only', 'js,kotlin'], LANGS), /どれか/);
  assert.throws(() => parseArgs(['--quick'], LANGS), /知らない引数/);
});

test('HAR-039：印の対象は、画面のソースと、JS のエンジン・一覧・比べる道具（どれかを変えたら印は古くなる）', () => {
  const t = TARGETS.siblings;
  assert.deepEqual(t.paths, ['src', 'web/index.html', 'web/style.css']);
  assert.deepEqual(t.also.map(a => [a.repo, a.paths]), [
    [JS_ENGINE, ['src/engine', 'src/core']],
    [resolve(ROOT), ['scripts/siblings-accepted.json', 'scripts/check-siblings.mjs', 'scripts/lib/siblings.mjs']],
  ]);
  // ハッシュは also の分も含む（エンジンだけを変えても印が古くなる）。画面の作業ブランチのない所（CI・わざと壊す確認の作業ツリー）でも確かめられるよう、このリポジトリのファイルで
  TARGETS.__probe = { repo: ROOT, paths: ['package.json'], also: [{ repo: ROOT, paths: ['scripts/lib/siblings.mjs'] }] };
  try {
    const withAlso = hashOf('__probe');
    TARGETS.__probe.also = [];
    assert.notEqual(hashOf('__probe'), withAlso);
  } finally { delete TARGETS.__probe; }
  // タグの前に hook が照らし合わせる名前と、道具が書く名前が同じ
  assert.match(readFileSync(join(ROOT, '.claude/hooks/commit-gate.py'), 'utf8'), /check\("siblings"\)/);
  assert.match(readFileSync(join(ROOT, 'scripts/check-siblings.mjs'), 'utf8'), /writeStamp\('siblings'/);
});

test('HAR-039：印の対象の JS のエンジンは、画面の作業ブランチの build:interp が読むリポジトリ', (t) => {
  const jsv = resolve(ROOT, '../JSVisualizer-multilang');
  const pkg = join(jsv, 'package.json');
  if (!existsSync(pkg)) return t.skip('画面がない');
  // 印と hook が守るのは、手元の作業ブランチ（タグを付ける所）だけ。CI はタグを取ってくる（ブランチにいない）ので、
  // そのタグの build:interp は古いエンジンを指していることがある（HAR-039 の追記）
  const onBranch = spawnSync('git', ['-C', jsv, 'symbolic-ref', '-q', 'HEAD']).status === 0;
  if (!onBranch) return t.skip('画面がブランチにない（CI はタグを取ってくる）');
  const entry = JSON.parse(readFileSync(pkg, 'utf8')).scripts['build:interp'].split(/\s+/)[1];
  assert.ok(resolve(pkg, '..', entry).startsWith(`${JS_ENGINE}/src/engine/`), `build:interp の入口 ${entry} が ${JS_ENGINE} の src/engine にない（harness-stamp.mjs の JS_ENGINE を直す）`);
});

test('HAR-039：前のタグにないサンプルは、比べるものと分け、今の画面でページのエラーがなければ通す', () => {
  assert.deepEqual(splitSamples(['fib', 'gen', 'sort', 'async'], ['sort', 'fib', 'gone']), { both: ['fib', 'sort'], added: ['gen', 'async'] });
  assert.deepEqual(splitSamples(['fib'], ['fib']), { both: ['fib'], added: [] });
  assert.equal(addedOk({ pageerrors: '' }), true);
  assert.equal(addedOk({ pageerrors: 'TypeError: x is undefined' }), false);
});

test('HAR-042：前の回が残した作業ツリーのうち、作ったプロセスがもういないもの（番号のない古い名前は 3 時間より古いもの）だけを片付ける', () => {
  const alive = (pid) => pid === 100;
  const hour = 60 * 60 * 1000;
  const age = (dir) => (dir.endsWith('old') ? 5 * hour : 10 * 60 * 1000);
  const dirs = [
    '/tmp/cppv-siblings-100-aaaa',   // 流している最中（番号のプロセスが生きている）
    '/tmp/cppv-siblings-200-bbbb',   // 番号のプロセスがもういない（SIGKILL で止められた）
    '/tmp/cppv-siblings-cCX34old',   // 番号のない古い名前（前の版）で、5 時間前
    '/tmp/cppv-siblings-dDX34q',     // 番号のない古い名前で、10 分前（ほかのセッションの前の版が流している最中かもしれない）
    '/tmp/cppv-mutation-200-eeee',   // ほかの道具の作業ツリー
    '/home/tanaka/projects/JavaVisualizer',   // リポジトリ本体
    '/tmp/cppv-siblings-200-bbbb',   // 同じものを 2 回（git worktree list と /tmp の両方に出る）
  ];
  assert.deepEqual(staleSiblingDirs(dirs, alive, age), ['/tmp/cppv-siblings-200-bbbb', '/tmp/cppv-siblings-cCX34old']);
});

test('HAR-042：check-siblings は、作業ツリーの名前に自分のプロセスの番号を入れ、起動のときに兄弟のリポジトリの残りも片付ける', () => {
  const src = readFileSync(join(ROOT, 'scripts/check-siblings.mjs'), 'utf8');
  assert.match(src, /mkdtempSync\(join\(tmpdir\(\), `cppv-siblings-\$\{process\.pid\}-`\)\)/);
  assert.match(src, /staleSiblingDirs\(\[\.\.\.listed\.keys\(\), \.\.\.inTmp\]/);
  assert.match(src, /new Set\(Object\.values\(SITES\)\.map\(s => s\.repo\)\)/);
});
