/**
 * c-debugger.js — CDebugger
 *
 * 共通コアの TraceDebugger の派生クラス。プログラムを最後まで実行してトレースを作り、ステップ操作
 * （stepIn/Over/Out/Back・humanStep・continue）は TraceDebugger のものを使う。humanStep の停止点は
 * C_NODE_CATEGORIES で決まる。
 */
import { TraceDebugger, ExecutionError, finalizePartialTrace } from 'js-interpreter/core';
import { parse } from './parse.js';
import { check } from './check.js';
import { evaluate, createRecorder, createRuntime } from './interpreter.js';
import { CRuntimeError, CCompileError, CSyntaxError, ExitSignal } from './errors.js';

/**
 * C のノード型の役割（共通コアの NodeCategories）
 * - 宣言・代入・++/--・return の exit、switch の当てはまった case（CaseMatch）で止まる
 */
export const C_NODE_CATEGORIES = Object.freeze({
  stopOnExit: ['VariableDeclaration', 'AssignmentExpression', 'UpdateExpression', 'ReturnStatement', 'CaseMatch'],
  call:       ['CallExpression'],
  block:      ['BlockStatement'],
  branch:     ['IfStatement', 'ConditionalExpression'],
  condLoop:   ['WhileStatement', 'DoWhileStatement'],
  forLoop:    ['ForStatement'],
  forInit:    ['VariableDeclaration'],
  exprStmt:   ['ExpressionStatement'],
});

/** malloc で確保して free していない領域（プログラムの終わりに知らせる） */
function leaksOf(rt) {
  return rt.alloc.heapBlocks.filter(b => !b.__c.freed).map(b => ({ bytes: b.__c.bytes, id: b.__c.id }));
}

/**
 * C のソースを実行してトレースを作る。
 * @param {string} source
 * @param {{ maxSteps?: number, stdin?: string, lang?: 'c'|'cpp' }} [options]
 * @returns {{ ast, trace, consoleLogs, exitCode, stdout: number[], leaks }}
 * @throws {CSyntaxError|CCompileError|ExecutionError}
 */
export function runC(source, { maxSteps = 100_000, stdin = '', lang = 'c' } = {}) {
  const ast = parse(source, { lang });
  check(ast);
  const recorder = createRecorder(maxSteps);
  const rt = createRuntime(recorder, ast, { stdin });
  try {
    evaluate(ast, rt.global, rt, 0, 0);
  } catch (e) {
    if (e instanceof ExitSignal) {
      rt.exitCode = e.code & 0xff;
      return { ast, trace: recorder.trace, consoleLogs: recorder.consoleLogs, exitCode: rt.exitCode, stdout: rt.stdout, leaks: leaksOf(rt) };
    }
    let err = e;
    if (e instanceof RangeError && /call stack|too much recursion/i.test(e.message)) {
      err = new CRuntimeError('stack-overflow', '関数の呼び出しが深くなりすぎました（再帰が止まっていない可能性があります）',
        recorder.trace[recorder.trace.length - 1]?.loc, 'stack overflow');
    }
    if (err instanceof CCompileError || err instanceof CSyntaxError) throw err;
    const ex = new ExecutionError(err, source, finalizePartialTrace(recorder.trace), ast, recorder.consoleLogs);
    ex.stdout = rt.stdout;
    throw ex;
  }
  return { ast, trace: recorder.trace, consoleLogs: recorder.consoleLogs, exitCode: rt.exitCode, stdout: rt.stdout, leaks: leaksOf(rt) };
}

export class CDebugger extends TraceDebugger {
  static nodeCategories = C_NODE_CATEGORIES;

  constructor(source, options = {}) {
    const maxSteps = options.maxSteps ?? 100_000;
    const { ast, trace, consoleLogs, exitCode, leaks } = runC(source, { maxSteps, stdin: options.stdin ?? '' });
    super({ source, trace, ast, consoleLogs, maxSteps });
    this.exitCode = exitCode;
    this.leaks = leaks;
  }
}

export { ExecutionError };
