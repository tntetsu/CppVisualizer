/**
 * run.mjs — C・C++ のファイルを CppVisualizer のエンジンで実行し、出力を表示する（確認用）
 *
 *   node scripts/run.mjs main.c [入力のファイル]     # 入力のファイルは scanf が読む（入力欄の内容）
 *   node scripts/run.mjs main.cpp [入力のファイル]   # 拡張子が .cpp なら C++ として動かす
 *
 * 標準出力にプログラムの出力（バイトのまま）、標準エラーにエラーとトレースの長さ・終了コードを出す。
 * 終了コードはプログラムと同じにする。
 */
import { runC } from '../src/engine/c-debugger.js';
import { readFileSync } from 'node:fs';

const src = readFileSync(process.argv[2], 'utf8');
try {
  const { trace, stdout, exitCode, leaks } = runC(src, { stdin: process.argv[3] ? readFileSync(process.argv[3], 'utf8') : '', lang: process.argv[2].endsWith('.cpp') ? 'cpp' : 'c' });
  process.stdout.write(Buffer.from(stdout));
  console.error(`[trace ${trace.length}] [exit ${exitCode}]${leaks.length ? ` [leak ${leaks.map(l => `${l.bytes} bytes`).join(', ')}]` : ''}`);
  process.exitCode = exitCode;
} catch (e) {
  if (e.stdout) process.stdout.write(Buffer.from(e.stdout));
  console.error(e.message);
  process.exitCode = 1;
}
