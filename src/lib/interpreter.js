/**
 * interpreter.js — インタープリター単体の配布物（c-interpreter・cpp-interpreter）の表の層の本体（ADR-028）
 *
 * C と C++ は同じエンジンで、C として読むか C++ として読むかだけが違う（決定 1）。入口の c-interpreter.js・
 * cpp-interpreter.js が makeInterpreter('c')・makeInterpreter('cpp') の結果を同じ名前で export する。
 * export する名前は Python・Java と同じ（run・createDebugger・toJSON・repr・typeName・traceToJSON・VERSION・BUILD）。
 * エンジンの内部（runC・CDebugger・値の表現）は約束しない。画面（src/lang/）は読み込まない（決定 8）。
 */
import { ExecutionError, TraceDebugger, ReturnSignal, BreakSignal, ContinueSignal, ThrowSignal } from 'js-interpreter/core';
import { runC, C_NODE_CATEGORIES } from '../engine/c-debugger.js';
import { CSyntaxError, CCompileError, CRuntimeError } from '../engine/errors.js';
import { createEncoder, toJSON, reprOf, typeName } from './to-json.js';
import { VERSION } from './version.js';

const MAX_STEPS_MESSAGE = /^\[MaxSteps\]/;

/** break・continue・return の文の値（評価器の中で使う印）。値として書かない（Java の 0.1.1 と同じ） */
const isSignal = (v) => v instanceof ReturnSignal || v instanceof BreakSignal || v instanceof ContinueSignal || v instanceof ThrowSignal;

/** ステップ実行の道具（トレースから作る。エラーで止まったトレースでも） */
class LibraryDebugger extends TraceDebugger {
  static nodeCategories = C_NODE_CATEGORIES;
}

/** 標準出力のバイト → 行の配列（Python・Java と同じ形。最後の行が改行で終わっていなくても 1 行） */
function outputLines(bytes) {
  const text = new TextDecoder().decode(Uint8Array.from(bytes ?? []));
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** 実行時の誤りの種類 → error.type（ADR-028 決定 3） */
function runtimeType(e) {
  if (e.kind === 'uncaught') return e.cppType ?? null;
  if (e.kind === 'unsupported') return 'Unsupported';
  if (e.kind === 'stack-overflow') return 'StackOverflow';
  if (e.kind === 'assert') return 'AssertionFailed';   // assert(条件) が成り立たない（ADR-051。未定義動作ではない）
  return `UndefinedBehavior:${e.kind}`;
}

/** 実行時の誤りの英語（捕まえられなかった例外は what() の文面。ADR-028 決定 3・4） */
const runtimeEnglish = (e) => (e.kind === 'uncaught' ? e.what ?? null : e.english);

/** イベントの env に出てくる変数の、宣言の型（Java の ADR-017 決定 6 と同じ。env にある名前だけに絞る） */
function typesOf(ev, envs) {
  const frame = ev.callStack.at(-1);
  const table = { ...(ev.callStack[0]?.globalTypes ?? {}), ...(frame?.globalTypes ?? {}), ...(frame?.varTypes ?? {}) };
  const out = {};
  for (const s of envs) for (const k of Object.keys(s)) if (table[k] !== undefined && !(k in out)) out[k] = table[k];
  return out;
}

/**
 * C か C++ のインタープリターを作る
 * @param {'c'|'cpp'} language
 */
export function makeInterpreter(language) {
  /* global __CPP_INTERPRETER_BUILD__ */
  const BUILD = Object.freeze({
    ...(typeof __CPP_INTERPRETER_BUILD__ !== 'undefined'
      ? __CPP_INTERPRETER_BUILD__
      : { version: VERSION, core: null, coreCommit: null, commit: null, source: true }),
    language,
  });

  /**
   * プログラム（1 つのファイル）を最後まで（またはエラーで止まるまで）実行し、トレースを返す。プログラムの誤りでは投げない。
   * @param {string} source main のあるプログラム
   * @param {{maxSteps?: number, stdin?: string, lang?: 'en'|'ja'}} [options]
   *   maxSteps：記録するイベントの数の上限（既定 100,000）。stdin：scanf・cin が読む文字列。
   *   lang：エラーメッセージ・注意の言語（既定 'en'。gcc・g++ と同じ文面。'ja' は初学者向けの日本語の説明）
   */
  function run(source, { maxSteps = 100_000, stdin = '', lang = 'en' } = {}) {
    if (typeof source !== 'string') throw new TypeError('run(source): source must be a string');
    if (lang !== 'en' && lang !== 'ja') throw new TypeError("run(source, { lang }): lang must be 'en' or 'ja'");
    const result = (status, trace, consoleLogs, error, { stdout = [], exitCode = null, leaks = [] } = {}) => ({
      status, source, trace, output: outputLines(stdout), consoleLogs, error, exitCode,
      leaks: leaks.map(l => ({ bytes: l.bytes, line: l.line, type: l.type, alloc: l.how })),
    });
    const err = (type, en, ja, loc) => ({ type, message: lang === 'en' ? en : ja, line: loc?.line ?? null, column: loc?.column ?? null });
    let r;
    try {
      r = runC(source, { maxSteps, stdin, lang: language, noticeLang: lang });
    } catch (e) {
      // 実行の前に見つかった誤り（構文・静的な検査。実行の途中で見つかるコンパイルエラーも）。英語は誤りの欄から作る（決定 4）
      if (e instanceof CSyntaxError) {
        const body = e.message.replace(/^構文エラー（\d+行目）: /, '');
        return result('syntax-error', [], [], err(e.unsupported ? 'Unsupported' : 'SyntaxError', e.gcc ?? body, body, e));
      }
      if (e instanceof CCompileError) {
        const body = e.message.replace(/^コンパイルエラー（[\d?]+行目）: /, '');
        return result('syntax-error', [], [], err(e.unsupported ? 'Unsupported' : 'CompileError', e.gcc ?? body, body, e.loc));
      }
      if (!(e instanceof ExecutionError)) {
        return result('internal-error', [], [], { type: null, message: String(e?.message ?? e), line: null, column: null });
      }
      const cause = e.cause;
      const trace = e.partialTrace ?? [];
      const logs = e.partialConsoleLogs ?? [];
      const rest = { stdout: e.stdout };
      if (cause instanceof RangeError && MAX_STEPS_MESSAGE.test(cause.message)) {
        return result('step-limit', trace, logs,
          err(null, `Execution stopped: exceeded the maximum of ${maxSteps.toLocaleString('en-US')} steps`, e.message, null), rest);
      }
      if (!(cause instanceof CRuntimeError)) {
        return result('internal-error', trace, logs, { type: null, message: e.message, line: null, column: null }, rest);
      }
      const ja = e.message.replace(/^実行時エラー(?:（\d+行目）)?: /, '');
      return result('runtime-error', trace, logs, err(runtimeType(cause), runtimeEnglish(cause), ja, cause.loc), rest);
    }
    return result('ok', r.trace, r.consoleLogs, null, r);
  }

  /**
   * run() の結果から、ステップ実行の道具を作る（エラーで止まったトレースでも作れる）
   * @param {object} result
   */
  function createDebugger(result) {
    if (!result || !Array.isArray(result.trace)) throw new TypeError('createDebugger(result): pass the result of run()');
    return new LibraryDebugger({ source: result.source, trace: result.trace, consoleLogs: result.consoleLogs ?? [] });
  }

  /**
   * トレース全体を JSON にできる形にする。値は toJSON の形。箱の id はトレースを通して同じ番号（決定 5）
   * @param {object[]} trace
   * @param {{env?: boolean}} [options] env：false で各イベントの変数（env）と型（types）を省く（既定 true）
   */
  function traceToJSON(trace, { env = true } = {}) {
    return trace.map((ev) => {
      const hasValue = ev.phase === 'exit' && ev.value !== undefined && !isSignal(ev.value);
      const envs = env ? ev.env ?? [] : [];
      const encode = createEncoder();
      const out = {
        phase: ev.phase,
        nodeType: ev.nodeType,
        loc: ev.loc,
        end: ev.end ?? null,
        depth: ev.depth,
        callDepth: ev.callDepth,
        callStack: ev.callStack.map(f => ({ name: f.name, loc: f.loc ?? null, callId: f.callId ?? null, args: (f.args ?? []).map(encode) })),
        matchIdx: ev.matchIdx,
      };
      if (env) {
        out.env = envs.map(s => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, encode(v)])));
        out.types = typesOf(ev, envs);
      }
      if (hasValue) out.value = encode(ev.value);
      if (ev.flow != null) out.flow = ev.flow;
      // スレッド（ADR-048）：すべてのスレッドの番号・見出し・状態・待っているもの・今いる行
      if (ev.flows) out.flows = ev.flows.map(f => ({ id: f.id, name: f.name, state: f.state, wait: f.wait ?? null, loc: f.loc ?? null }));
      return out;
    });
  }

  /**
   * 値の C の書き方（'a'・&a[1]・{1, 2, 3}・Point{1, 2}・"hi"・?）。利用者のコードを呼ばない
   * @param {*} value
   */
  const repr = (value) => reprOf(value, language);

  return { run, createDebugger, toJSON, repr, typeName, traceToJSON, VERSION, BUILD };
}
