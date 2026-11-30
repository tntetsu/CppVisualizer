/**
 * dom-cache.mjs — 画面の回帰テスト（test:dom）の「比べる相手」の記録を、リポジトリの外に置いて再利用する（HAR-024）
 *
 * 比べる相手（既定は HEAD）の表示の記録は、次の 4 つが同じなら毎回同じになる。これらから鍵を作り、
 * サンプルごとの記録（JSON）を ~/.cache/cppvisualizer/test-dom/<鍵>/ に置く（同じ PC で作業するときだけ効く）。
 *   - 比べる相手のソース（コミットの tree）
 *   - 画面と共通コア（兄弟の worktree の HEAD と、作業中の変更・未追跡のファイルの中身）
 *   - 撮る道具（scripts/lib/dom-capture.mjs）と、依存のパッケージ（package-lock.json）
 * 全サンプルの記録がそろっていれば、比べる相手の作業ツリーを作ってビルドすることも省ける。
 * 置き場所は環境変数 TEST_DOM_CACHE で変えられる。--no-cache で使わない。古い鍵は新しいほうから KEEP 個だけ残す。
 * 表示が落ち着かないまま取り込んだ記録（unsettled）は置かない（ぶれた記録を使い回さない）。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const KEEP = 3;

const gitOut = (cwd, ...a) => {
  try { return execFileSync('git', a, { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 }).toString(); } catch { return ''; }
};

/** 兄弟の worktree の今の中身（HEAD・作業中の変更・未追跡のファイルの中身） */
function worktreeState(dir) {
  const h = createHash('sha256');
  h.update(gitOut(dir, 'rev-parse', 'HEAD'));
  h.update(gitOut(dir, 'diff', 'HEAD'));
  for (const f of gitOut(dir, 'ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean).sort()) {
    h.update(f);
    try { h.update(readFileSync(join(dir, f))); } catch { /* 消えた・読めない */ }
  }
  return h.digest('hex');
}

/** 比べる相手 base の記録の鍵 */
export function cacheKey(root, base) {
  const h = createHash('sha256');
  h.update(`tree:${gitOut(root, 'rev-parse', `${base}^{tree}`).trim()}\n`);
  for (const dep of ['js-visualizer', 'js-interpreter']) {
    let dir;
    try { dir = realpathSync(join(root, 'node_modules', dep)); } catch { continue; }
    h.update(`${dep}:${worktreeState(dir)}\n`);
  }
  for (const f of ['scripts/lib/dom-capture.mjs', 'package-lock.json']) h.update(readFileSync(join(root, f)));
  return h.digest('hex').slice(0, 24);
}

export function openCache(root, base, { disabled = false } = {}) {
  const top = process.env.TEST_DOM_CACHE ?? join(homedir(), '.cache', 'cppvisualizer', 'test-dom');
  const key = cacheKey(root, base);
  const dir = join(top, key);
  const file = (label) => join(dir, `${label.replace(/[^\w.-]/g, '_')}.json`);
  const read = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
  return {
    key, dir, disabled,
    /** 比べる相手のサイトの情報（サンプルの一覧と開く場所） */
    getSites: () => (disabled ? null : read(join(dir, 'sites.json'))),
    putSites(sites) { if (disabled) return; mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'sites.json'), JSON.stringify(sites)); },
    get: (label) => (disabled ? null : read(file(label))),
    put(label, record) { if (disabled) return; mkdirSync(dir, { recursive: true }); writeFileSync(file(label), JSON.stringify(record)); },
    /** 使った鍵を新しくし、古い鍵を消す（新しいほうから KEEP 個） */
    finish() {
      if (disabled || !existsSync(dir)) return;
      const now = new Date();
      utimesSync(dir, now, now);
      const keys = readdirSync(top).map(k => ({ k, t: statSync(join(top, k)).mtimeMs })).sort((a, b) => b.t - a.t);
      for (const { k } of keys.slice(KEEP)) rmSync(join(top, k), { recursive: true, force: true });
    },
  };
}
