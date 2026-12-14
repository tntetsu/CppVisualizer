/**
 * c-debugger.js — CDebugger
 *
 * 共通コアの TraceDebugger の派生クラス。プログラムを最後まで実行してトレースを作り、ステップ操作
 * （stepIn/Over/Out/Back・humanStep・continue）は TraceDebugger のものを使う。humanStep の停止点は
 * C_NODE_CATEGORIES で決まる。
 */
import { TraceDebugger, ExecutionError, finalizePartialTrace, drive } from 'js-interpreter/core';
import { parse } from './parse.js';
import { check } from './check.js';
import { evaluate, createRecorder, createRuntime, cloneValue, CppThrow } from './interpreter.js';
import { CRuntimeError, CCompileError, CSyntaxError, ExitSignal } from './errors.js';
import { typeName } from './types.js';
import { collectNotices, noticeText } from './notices.js';
import { DeadlockError } from './threads.js';

/**
 * C のノード型の役割（共通コアの NodeCategories）
 * - 宣言・代入・++/--・return の exit、switch の当てはまった case（CaseMatch）で止まる
 */
export const C_NODE_CATEGORIES = Object.freeze({
  stopOnExit: ['VariableDeclaration', 'AssignmentExpression', 'UpdateExpression', 'ReturnStatement', 'CaseMatch', 'LoopBinding',
    'CatchBinding', 'ThrowStatement', 'FieldInit'],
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
  return rt.alloc.heapBlocks.filter(b => !b.__c.freed)
    .map(b => ({ bytes: b.__c.bytes, id: b.__c.id, line: b.__c.allocLine ?? null, type: typeName(b.__c.ctype), how: b.__c.allocKind ?? 'malloc', maker: b.__c.owner ? b.__c.maker ?? null : null, shared: b.__c.owner === 'shared' }));   // maker・shared：スマートポインタが持つ箱（ADR-046）
}

/**
 * 解放し忘れの知らせ（コンソールの warn の行。本物の出力 stdout とは別。ADR-006）。
 * 本物の C は何も言わないが、AddressSanitizer の LeakSanitizer は終わりに知らせる。その文面に寄せる
 * @param {'ja'|'en'} lang
 */
export function leakNotice(leaks, lang) {
  const total = leaks.reduce((a, l) => a + l.bytes, 0);
  // 同じ行・同じ型の領域はまとめる（13 行目の malloc の Node × 5）
  const groups = [];
  for (const l of leaks) {
    const g = groups.find(x => x.line === l.line && x.type === l.type);
    if (g) { g.count++; g.bytes += l.bytes; } else groups.push({ line: l.line, type: l.type, count: 1, bytes: l.bytes });
  }
  const shown = groups.slice(0, 3);
  const more = groups.length > shown.length;
  if (lang === 'en') {
    const items = shown.map(g => `${g.count > 1 ? `${g.count} x ` : ''}${g.type} allocated at line ${g.line}`).join('; ');
    return `warning: memory leak: ${total} bytes in ${leaks.length} block${leaks.length > 1 ? 's were' : ' was'} not freed (${items}${more ? '; …' : ''})`;
  }
  // C++ の new で確保した領域は delete で解放する（ADR-009 の追記 5a）
  const byNew = leaks.every(l => l.how !== 'malloc'), byMalloc = leaks.every(l => l.how === 'malloc');
  const items = shown.map(g => { const l = leaks.find(x => x.line === g.line && x.type === g.type); return `${g.line} 行目の ${l.maker ? `${l.maker} で作った` : `${l.how} で確保した`} ${g.type}${g.count > 1 ? ` × ${g.count}` : ''}`; }).join('、');
  const release = byMalloc ? 'free' : byNew ? 'delete' : 'free・delete';
  // shared_ptr が持つ箱が残った：持ち主の数が 0 にならなかった（互いを指す shared_ptr。ADR-046）
  if (leaks.every(l => l.shared)) return `⚠ 解放されなかった領域が ${leaks.length} つあります（合わせて ${total} バイト）：${items}${more ? ' など' : ''}。shared_ptr どうしが互いを指していると、持ち主の数が 0 にならず解放されません（片方を weak_ptr にします）`;
  return `⚠ ${release} していない領域が ${leaks.length} つあります（合わせて ${total} バイト）：${items}${more ? ' など' : ''}。使い終わった領域は ${release} で解放します`;
}

/**
 * プログラムが終わったとき、解放し忘れた箱を最後のイベントに持たせる（メモリのビューが描く。ADR-006 の追記）。
 * 複製は 1 つの対応表で作るので、箱の中のポインタ（連結リストの next）は、複製した箱どうしを指す
 */
function attachLeaked(recorder, rt) {
  const last = recorder.trace.at(-1);
  const blocks = rt.alloc.heapBlocks.filter(b => !b.__c.freed);
  if (!last || !blocks.length) return;
  const seen = new WeakMap();
  last.leaked = blocks.map(b => cloneValue(b, seen));
  for (const c of last.leaked) c.__c = { ...c.__c, leaked: true };
}

/**
 * 誰も動けなくなった（デッドロック。ADR-048 ★3）：本物は止まったまま返らないので、どのスレッドが何を待っているかを説明して終える
 */
function deadlockError(e, recorder) {
  const list = e.waiting.map(th => `${th.name} は ${waitJa(th.wait)}`).join('、');
  const listEn = e.waiting.map(th => `${th.name} is waiting for ${th.wait}`).join('; ');
  return new CRuntimeError('deadlock', `デッドロック：どのスレッドも先に進めません（${list}）。本物のプログラムは、ここで止まったまま終わりません`,
    recorder.trace.at(-1)?.loc ?? null, `deadlock: all threads are blocked (${listEn})`);
}

/** 待ちの説明（threads.js の wait）を日本語に */
function waitJa(w) {
  let m;
  if ((m = w?.match(/^join (.*)$/))) return `${m[1]} の終わりを待っています`;
  if ((m = w?.match(/^lock (\S+) \(held by (.*)\)$/))) return `mutex ${m[1]} を待っています（持っているのは ${m[2]}）`;
  if ((m = w?.match(/^notify (.*)$/))) return `${m[1]} の notify を待っています`;   // condition_variable（段階 2）
  if ((m = w?.match(/^signal (.*)$/))) return `${m[1]} の pthread_cond_signal を待っています`;   // C の pthread_cond_t（段階 3）
  if ((m = w?.match(/^get (\S+) \((.*)\)$/))) return `future ${m[1]} の結果（${m[2]} の終わり）を待っています`;
  if ((m = w?.match(/^get (\S+)$/))) return `future ${m[1]} の結果（promise の set_value）を待っています`;
  if ((m = w?.match(/^sleep (\S+) s$/))) return `sleep(${m[1]}) で ${m[1]} 秒待っています`;   // C の <unistd.h>（段階 3）
  if ((m = w?.match(/^usleep (\S+) us$/))) return `usleep(${m[1]}) で ${m[1]} マイクロ秒待っています`;
  return `${w} を待っています`;
}

/**
 * main が終わったとき、途中で止まった detach したスレッドを、コンソールの注意として知らせる（★5 案 a）。
 * C の pthread（段階 3 ★11 案 a）は terminate がないので、join しないまま途中で止まったスレッドと、終わったが join も detach も
 * しなかったスレッド（片付け忘れ。解放し忘れた箱と同じ）も知らせる
 */
function noteDetached(recorder, rt, lang) {
  if (!lang || !recorder.trace.length) return;
  const join = (list) => list.map(th => th.name).join(lang === 'en' ? ', ' : '・');
  const s = (list) => (list.length > 1 ? 's' : '');
  const push = (text) => recorder.consoleLogs.push({ atIndex: recorder.trace.length - 1, level: 'warn', text });
  const left = rt.threads.unfinished().filter(th => th.detached);
  if (left.length) {
    push(lang === 'en'
      ? `warning: detached thread${s(left)} ${join(left)} stopped in the middle because main returned`
      : `⚠ detach したスレッド ${join(left)} は、main が終わったので途中で止まりました（最後まで動かすには join で待ちます）`);
  }
  if (rt.ast.lang !== 'c') return;
  const cut = rt.threads.unfinished().filter(th => !th.detached);
  if (cut.length) {
    push(lang === 'en'
      ? `warning: thread${s(cut)} ${join(cut)} stopped in the middle because main returned without pthread_join`
      : `⚠ スレッド ${join(cut)} は、pthread_join で待たないまま main が終わったので、途中で止まりました（最後まで動かすには pthread_join で待ちます）`);
  }
  const done = rt.threads.list.filter(th => th !== rt.threads.main && th.state === 'done' && !th.joined && !th.detached);
  if (done.length) {
    push(lang === 'en'
      ? `warning: thread${s(done)} ${join(done)} finished but ${done.length > 1 ? 'were' : 'was'} neither joined nor detached (its resources are not released)`
      : `⚠ スレッド ${join(done)} は終わりましたが、pthread_join も pthread_detach もしていません（スレッドの後片付けがされません。pthread_join で待つか、待たないなら pthread_detach します）`);
  }
}

/** プログラムが終わったとき、解放し忘れをコンソールの最後の行として足す */
function noteLeaks(recorder, leaks, lang) {
  if (!lang || !leaks.length || !recorder.trace.length) return;
  recorder.consoleLogs.push({ atIndex: recorder.trace.length - 1, level: 'warn', text: leakNotice(leaks, lang) });
}

/**
 * C のソースを実行してトレースを作る。
 * @param {string} source
 * @param {{ maxSteps?: number, stdin?: string, lang?: 'c'|'cpp', noticeLang?: 'ja'|'en'|null }} [options]
 *   noticeLang：注意（ADR-007）と解放し忘れ（ADR-006）をコンソールに知らせる言語（画面から。null なら知らせない）
 * @returns {{ ast, trace, consoleLogs, exitCode, stdout: number[], leaks }}
 * @throws {CSyntaxError|CCompileError|ExecutionError}
 */
export function runC(source, { maxSteps = 100_000, stdin = '', lang = 'c', noticeLang = null } = {}) {
  const ast = parse(source, { lang });
  check(ast);
  const notices = collectNotices(ast);
  const recorder = createRecorder(maxSteps);
  // 注意（gcc が警告するが止めない書き方。ADR-007）は、コンソールの最初の行として、最初のステップから見せる
  if (noticeLang) for (const n of notices) recorder.consoleLogs.push({ atIndex: 0, level: 'warn', text: noticeText(n, noticeLang) });
  const rt = createRuntime(recorder, ast, { stdin });
  try {
    // スレッド（ADR-048）：main のスレッドからスケジューラーで動かす（スレッドを作らなければ drive と同じ）。
    // main が終わったら、ほかのスレッドが途中でも終わる（本物と同じ。★5 案 a）
    rt.threads.run(evaluate(ast, rt.global, rt, 0, 0));
    noteDetached(recorder, rt, noticeLang);
  } catch (e) {
    if (e instanceof ExitSignal) {
      rt.exitCode = e.code & 0xff;
      const leaks = leaksOf(rt);
      noteLeaks(recorder, leaks, noticeLang);
      attachLeaked(recorder, rt);
      return { ast, trace: recorder.trace, consoleLogs: recorder.consoleLogs, exitCode: rt.exitCode, stdout: rt.stdout, leaks };
    }
    let err = e;
    if (e instanceof CppThrow) {
      // 捕まえられなかった C++ の例外：g++ のプログラムは terminate で止まる（ADR-009 の追記 5c）
      const tn = e.type?.kind === 'exc' ? `std::${e.type.name}` : e.type ? typeName(e.type).replace(/ \*/g, '*') : '?';
      const what = e.value?.__type__ === 'CppException' ? new TextDecoder().decode(Uint8Array.from(e.value.msg)) : null;
      err = new CRuntimeError('uncaught', `例外（${tn}）が投げられましたが、どの catch でも捕まえられませんでした${what ? `（what(): ${what}）` : ''}${e.hint ? `。${e.hint}` : ''}`,
        e.loc, `terminate called after throwing an instance of '${tn}'${what ? `\n  what():  ${what}` : ''}`).cpp(tn, what);
    }
    if (e instanceof DeadlockError) err = deadlockError(e, recorder);   // ADR-048
    if (e instanceof RangeError && /call stack|too much recursion/i.test(e.message)) {
      // JS 自体のスタックがあふれた。評価器は JS のスタックを使わないので（ADR-016）、ここに来るのは、入れ子の駆動役
      // （std::sort の比べ方の関数）の中で、さらに sort を深く入れ子に呼んだときだけ。
      // 止まる再帰でもここに来るので、止まらない再帰と決めつけない（ADR-004 の追記「再帰の深さ」）
      const last = recorder.trace[recorder.trace.length - 1];
      err = new CRuntimeError('stack-overflow',
        `関数の呼び出しが ${last?.callDepth ?? 0} 段の深さになり、このツールで扱える深さを超えました。再帰が止まっていないか確かめてください（止まる再帰なら、本物の処理系ではもっと深くまで動きます）`,
        last?.loc, 'stack overflow');
    }
    if (err instanceof CCompileError || err instanceof CSyntaxError) throw err;
    const ex = new ExecutionError(err, source, finalizePartialTrace(recorder.trace), ast, recorder.consoleLogs);
    ex.stdout = rt.stdout;
    throw ex;
  }
  const leaks = leaksOf(rt);
  noteLeaks(recorder, leaks, noticeLang);
  attachLeaked(recorder, rt);
  return { ast, trace: recorder.trace, consoleLogs: recorder.consoleLogs, exitCode: rt.exitCode, stdout: rt.stdout, leaks };
}

export class CDebugger extends TraceDebugger {
  static nodeCategories = C_NODE_CATEGORIES;

  constructor(source, options = {}) {
    const maxSteps = options.maxSteps ?? 100_000;
    const { ast, trace, consoleLogs, exitCode, leaks } = runC(source, { maxSteps, stdin: options.stdin ?? '', noticeLang: options.noticeLang ?? null, lang: options.lang ?? 'c' });
    super({ source, trace, ast, consoleLogs, maxSteps });
    this.exitCode = exitCode;
    this.leaks = leaks;
  }
}

export { ExecutionError };
