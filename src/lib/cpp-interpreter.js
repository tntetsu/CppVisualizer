/**
 * cpp-interpreter.js — インタープリター単体の配布物（cpp-interpreter）の入口（ADR-028）。プログラムを C++ として読む
 *
 *   import { run } from 'https://tntetsu.github.io/CppVisualizer/lib/cpp-interpreter-0.1.14.js';
 *   const result = run(source);
 *   result.status   // 'ok'・'syntax-error'・'runtime-error'・'step-limit'・'internal-error'
 *   result.output   // 出力の行
 *   result.trace    // 式の評価の単位のイベントの配列
 *
 * ここから export するものだけを約束する（docs/library.md）。中身は interpreter.js（C と C++ で共有）。
 * scripts/build-lib.mjs が、共通コアと @lezer/cpp を中に含めた 1 つの ES モジュールにする。
 */
import { makeInterpreter } from './interpreter.js';

const I = makeInterpreter('cpp');
export const { run, createDebugger, toJSON, repr, typeName, traceToJSON, VERSION, BUILD } = I;
