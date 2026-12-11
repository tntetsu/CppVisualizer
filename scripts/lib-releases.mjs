/**
 * lib-releases.mjs — インタープリター単体（c-interpreter・cpp-interpreter）の Release に出した版を扱う（ADR-028 決定 1）
 *
 *   node scripts/lib-releases.mjs list              # Release に出した版（新しい順）
 *   node scripts/lib-releases.mjs fetch web/lib     # 公開のとき：web/lib/ の配布物を、Release に出した版だけに置き換える
 *
 * Pages の lib/ には Release に出した版だけを置く（main の作りかけのエンジンは配らない）。Release はタグ cpp-interpreter-vX.Y.Z
 * 1 つに C と C++ の配布物を添付する。fetch は、すべての版の c-interpreter-X.Y.Z.js・cpp-interpreter-X.Y.Z.js を取ってきて、
 * いちばん新しい版を c-interpreter.js・cpp-interpreter.js にも写す。版を固定した URL は、次の版を出しても消えない。
 * Release がまだ 1 つもなければ、lib/ を置かない（利用例が読む c-interpreter.js がないため）。
 * gh（GitHub CLI）を使う。CI では GH_TOKEN に github.token を渡す。
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REPO = 'tntetsu/CppVisualizer';
const TAG = /^cpp-interpreter-v(\d+)\.(\d+)\.(\d+)$/;
const LANGUAGES = ['c', 'cpp'];

/** 版の文字列を新しい順に並べる */
export function sortVersions(versions) {
  const key = (v) => v.split('.').map(Number);
  return [...versions].sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
  });
}

/** Release に出した版（新しい順） */
export function releasedVersions() {
  const out = execFileSync('gh', ['release', 'list', '--repo', REPO, '--limit', '200', '--json', 'tagName', '--jq', '.[].tagName'], { encoding: 'utf8' });
  return sortVersions(out.split('\n').map(t => t.trim().match(TAG)).filter(Boolean).map(m => `${m[1]}.${m[2]}.${m[3]}`));
}

/**
 * 1 つの版の配布物（ライブラリ）を dir に取ってくる。取ってきたファイルのパスを言語ごとに返す
 * @returns {{c: string, cpp: string}}
 */
export function downloadRelease(version, dir) {
  const out = {};
  for (const l of LANGUAGES) {
    execFileSync('gh', ['release', 'download', `cpp-interpreter-v${version}`, '--repo', REPO, '--pattern', `${l}-interpreter-${version}.js`, '--dir', dir, '--clobber'], { stdio: 'inherit' });
    out[l] = join(dir, `${l}-interpreter-${version}.js`);
  }
  return out;
}

/** web/lib/ の配布物を、Release に出した版だけに置き換える */
export function fetchReleases(dir) {
  if (!existsSync(dir)) return [];
  for (const f of readdirSync(dir)) if (/^c(pp)?-interpreter.*\.m?js$/.test(f)) rmSync(join(dir, f));
  const versions = releasedVersions();
  if (!versions.length) {
    rmSync(dir, { recursive: true, force: true });
    return [];
  }
  for (const v of versions) downloadRelease(v, dir);
  for (const l of LANGUAGES) copyFileSync(join(dir, `${l}-interpreter-${versions[0]}.js`), join(dir, `${l}-interpreter.js`));
  return versions;
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const [cmd, dir] = process.argv.slice(2);
  if (cmd === 'list') console.log(releasedVersions().join('\n') || '（まだない）');
  else if (cmd === 'fetch' && dir) {
    const v = fetchReleases(resolve(dir));
    console.log(v.length ? `lib/ に ${v.join(', ')} を置いた（c-interpreter.js・cpp-interpreter.js は ${v[0]}）` : 'Release がまだないので、lib/ を置かない');
  } else {
    console.error('使い方：node scripts/lib-releases.mjs list | fetch <dir>');
    process.exit(2);
  }
}
