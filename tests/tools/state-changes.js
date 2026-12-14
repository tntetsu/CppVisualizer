/**
 * state-changes.js — CDebugger のトレースから、変数の状態の変化の列を作る（tests/line-state.test.js が使う）
 *
 * 本物の C 側（tests/tools/trace_states.py。gdb）と同じ時点・同じ書き方にする。
 * 時点は JavaVisualizer の tests/tools/state-changes.js と同じ：フレームの最初のイベント、同じフレームで行が変わった
 * 最初の enter のイベント、フレームを抜ける直前のイベント、呼んだ先から戻った最初のイベント。
 * 変化は「そのフレームで最後に記録した値」と比べる（ブロックを抜けて見えなくなった変数の値も覚えておく。gdb と同じ）。
 */
import { CChar, UNINIT, isPtr } from '../../src/engine/memory.js';
import { generalDigits } from '../../src/engine/format.js';
import { classDtor, ownsDtor } from '../../src/engine/check.js';

/** trace_states.py の srepr と同じ書き方 */
export function srepr(v, depth = 0, as = null) {
  // 基底クラスの参照が派生クラスのオブジェクトに結び付いている（const Animal &a = dog）：gdb は参照の型のフィールドだけを読む（Phase 7）
  if (v?.__type__ === 'CRef') return srepr(v.value, depth, v.to?.kind === 'struct' ? v.to : null);
  if (v?.__type__ === 'CppException') return '<exception>';   // 標準の例外（gdb の側も中身を比べない）
  if (v?.__type__ === 'CppMap') return `{${v.items.map(p => `${srepr(p.fields.first, depth + 1)}: ${srepr(p.fields.second, depth + 1)}`).join(', ')}}`;   // std::map
  if (v?.__type__ === 'CppString') return JSON.stringify(new TextDecoder().decode(Uint8Array.from(v.bytes)));   // std::string   // C++ の参照：その時点の参照先の値（gdb も参照先の値を読む）
  if (v?.__type__ === 'CStream') return '<stream>';   // ostream &os（Phase 7c。gdb の側も中身を比べない）
  if (v === UNINIT) return '?';
  if (v?.__type__ === 'CFnPtr') return '<ptr>';   // 関数へのポインタ（Phase 6a。gdb の側もアドレスを比べない）
  if (v === null) return 'NULL';
  // イテレーター（ADR-038）：コンテナの何番目を指すか（end() は要素の数。gdb の側も同じに書く）
  if (isPtr(v) && v.gen !== undefined) return `<it+${v.base?.__type__ === 'CppString' ? v.offset : v.offset / Math.max(v.to.size, 1) - (v.base?.__c?.lo ?? 0)}>`;   // deque は先頭の動かない番号から（ADR-043）
  if (v?.__type__ === 'CNodeIter') {
    const items = v.cont.__type__ === 'CppMap' ? v.cont.items : v.cont;
    if (v.item?.__type__ === 'CEnd' && v.cont.__c?.ctype?.unordered) return '<it+end>';   // unordered の end()（gdb の側も同じ。ADR-040）
    const i = v.item?.__type__ === 'CEnd' ? items.length : (v.cont.__ids ?? items).indexOf(v.item);   // multiset は要素ごとの印で見分ける（ADR-042）
    return i < 0 ? '<it?>' : `<it+${i}>`;
  }
  if (isPtr(v)) return '<ptr>';
  if (v instanceof CChar) return String(v.code);
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') {
    if (Number.isInteger(v) && !Object.is(v, -0) && Math.abs(v) < 2 ** 53) return String(v);
    if (Number.isNaN(v)) return 'nan';
    if (!Number.isFinite(v)) return v > 0 ? 'inf' : '-inf';
    return (v < 0 || Object.is(v, -0) ? '-' : '') + generalDigits(Math.abs(v), 17);
  }
  if (Array.isArray(v)) return depth >= 3 ? '[…]' : `[${v.map(x => srepr(x, depth + 1)).join(', ')}]`;
  if (v?.__type__ === 'CStruct') {
    if (depth >= 3) return '{…}';
    return `{${(as ?? v.__c.ctype).fields.map(f => `${f.name}=${srepr(v.fields[f.name], depth + 1)}`).join(', ')}}`;
  }
  return String(v);
}

/** スレッドの値（ADR-048）：thread・mutex・lock と vector<thread>。段階 2 の condition_variable・future・promise（CSync）と vector<future<int>> */
const SYNC = new Set(['CThread', 'CMutex', 'CLock', 'CSync']);
const isSync = (v) => (v?.__type__ === 'CRef' ? isSync(v.value) : SYNC.has(v?.__type__) || (Array.isArray(v) && ['thread', 'future', 'pthread', 'mutex', 'condvar'].includes(v.__c?.ctype?.of?.kind)));   // auto &t : ts の参照も。C の pthread_t ts[3]（段階 3）

/** i（呼んだ先から戻った最初のイベント）のあと、同じフレームが別の行へ移る前に、同じ行から次の関数を呼ぶか */
function callsAgainOnLine(trace, i) {
  const ev = trace[i], depth = ev.callDepth, line = ev.loc.line, id = ev.callStack.at(-1)?.callId;
  for (let k = i + 1; k < trace.length; k++) {
    const t = trace[k];
    if (t.callDepth < depth) return false;
    if (t.callDepth > depth) return t.callStack[depth]?.loc?.line === line;   // 呼んだ先の呼び出しの場所の行
    if (t.callStack.at(-1)?.callId !== id) return false;
    if (t.phase === 'enter' && t.loc.line !== line) return false;
  }
  return false;
}

/**
 * スレッド（ADR-048）を使うプログラム：スレッドごとの変化の列（「T番号|関数名:変数名=値」。番号は main が 1、あとは作った順。
 * gdb の番号と同じ）。エンジンと本物では、スレッドをまたいだ順が違うので、スレッドごとに分けて比べる（trace_states.py の main_threads）
 */
export function threadStateChanges(trace) {
  const byFlow = new Map();
  for (const ev of trace) {
    const id = ev.flow ?? 1;
    if (!byFlow.has(id)) byFlow.set(id, []);
    byFlow.get(id).push(ev);
  }
  const out = {};
  for (const [id, evs] of [...byFlow].sort((a, b) => a[0] - b[0])) {
    const root = id === 1 ? 'main' : evs.find(e => e.callStack.length)?.callStack[0].name;
    out[`T${id}`] = stateChanges(evs, root);
  }
  return out;
}

/** CDebugger のトレースから、変数の状態の変化の列を作る（root は一番外の関数。スレッドの関数のときは、その名前） */
export function stateChanges(trace, root = 'main') {
  const changes = [];
  const prev = new Map();      // callId → 最後に記録した値
  const lastLine = new Map();  // callId → 直前のイベントの行
  const returnedTo = new Set(); // 呼んだ先から戻ってきて、まだ記録していないフレームの callId
  let started = false;          // main に入ったか（gdb は main から追う。C++ のグローバルのオブジェクトのコンストラクタは比べない）
  // new[]・delete[] で同じ所から続けて呼ぶコンストラクタ・デストラクタ（frame.site が同じ）は、gdb の側の道具では
  // 1 回の呼び出しに見える（戻り先も同じ）。同じに数える
  const alias = new Map();
  let lastLeft = null;          // 直前に抜けたフレーム { site, name, key }
  const lastSeen = new Map();   // callId → 最後のイベントで見えていたスマートポインタの変数の値（ADR-046）
  for (let i = 0; i < trace.length; i++) {
    const ev = trace[i];
    if (ev.callDepth === 0 || !ev.callStack.length) continue;   // 関数の外（グローバル変数の初期化）
    if (!started && ev.callStack[0].name !== root) continue;
    if (started && ev.callStack[0].name !== root) break;   // main を抜けた（グローバルのオブジェクトのデストラクタ。gdb はここで止まる）
    started = true;
    // コンパイラが作るコンストラクタ・デストラクタの中から呼んだもの（gdb はその中に入らない）は比べない
    // 例外が抜けるときのデストラクタ（ライブラリの中から呼ばれ、gdb は止まらない）も比べない
    if (ev.callStack.some(f => f.site === 'implicit' || f.site === 'unwind')) continue;
    const frame = ev.callStack[ev.callStack.length - 1];
    if (!alias.has(frame.callId) && !prev.has(frame.callId) && frame.site && frame.site !== 'library' && lastLeft?.site === frame.site && lastLeft.name === frame.name) {
      alias.set(frame.callId, lastLeft.key);
    }
    const key = alias.get(frame.callId) ?? frame.callId;
    const next = trace[i + 1];
    const first = !prev.has(key);
    const leaving = !next || next.callDepth < ev.callDepth;
    // このフレームの最後のイベント（呼び出し元へ戻る、または同じ深さの次の呼び出しへ移る）
    const last = leaving || (next.callDepth === ev.callDepth && next.callStack.at(-1)?.callId !== frame.callId);
    if (last) lastLeft = { site: frame.site, name: frame.name, key };
    // スマートポインタの変数（ADR-046）：ブロックの終わりにデストラクタを呼ぶので、gdb はブロックの } で止まり、スコープを抜ける前の
    // 値を見せる（t = move(…) のあとの t=NULL）。スマートポインタの変数が見えなくなったら、その前のイベントで止まったとして記録する
    const env = ev.frameEnvs[ev.frameEnvs.length - 1] ?? {};
    const seen = lastSeen.get(key);
    const now = {};
    for (const k of Object.keys(env)) if (env[k]?.__type__ !== 'CClosure' && k !== '...' && frame.varTypes?.[k] !== 'va_list' && !isSync(env[k]) && !/^pthread_(t|mutex_t|cond_t)\b/.test(frame.varTypes?.[k] ?? '')) now[k] = env[k];
    lastSeen.set(key, now);
    // デストラクタを呼ぶ値（vector<C>・C のフィールドの vector を持つクラスなど。ADR-047）も同じ（gdb は } で止まる）
    const ends = (k) => /_ptr</.test(frame.varTypes?.[k] ?? '') || (() => { const t = seen[k]?.__c?.ctype; return !!t && (classDtor(t) || ownsDtor(t)); })();
    if (seen && prev.has(key) && Object.keys(seen).some(k => !(k in env) && ends(k))) {
      const old = prev.get(key);
      for (const k of Object.keys(seen).sort()) {
        if ((frame.captureNames ?? []).includes(k)) continue;
        const v = srepr(seen[k]);
        if (old[k] !== v) { changes.push(`${frame.lambda ? 'lambda' : frame.name}:${k}=${v}`); old[k] = v; }
      }
    }
    const newLine = ev.phase === 'enter' && lastLine.get(key) !== ev.loc.line;
    if (ev.phase === 'enter') lastLine.set(key, ev.loc.line);
    // 呼んだ先から戻った所：gdb は、同じ行の中で次の関数を呼ぶなら止まらずにその中まで進む（(p += q) += q; の 1 つ目の
    // operator+= から戻った所では p の途中の値を見せない。Phase 8）。行の最後なら次の行の始まりで止まる
    // ライブラリの中から呼んだ比べ方（site 'library'。map・set の operator< など）から戻った所：gdb はライブラリの中へ戻り、
    // 呼んだ行の途中では止まらない（cost[{2, 0}] = 8; の新しい要素の 0 を見せない。ADR-044）
    // ライブラリの中から呼んだデストラクタ・コンストラクタ（site 'implicit'。vector が領域を取り直して古い要素を壊す・emplace_back で作る。ADR-047）
    // から戻った所も、gdb はライブラリの中へ戻るので止まらない
    if (i > 0 && trace[i - 1].callDepth > ev.callDepth && !['library', 'implicit'].includes(trace[i - 1].callStack[ev.callDepth]?.site) && !callsAgainOnLine(trace, i)) returnedTo.add(key);
    const returned = returnedTo.has(key);
    if (returned) returnedTo.delete(key);
    if (!(first || leaving || newLine || returned)) continue;
    const vars = { ...(ev.frameEnvs[ev.frameEnvs.length - 1] ?? {}) };
    // ラムダ式（Phase 6b）：キャプチャした変数は比べない（gdb ではクロージャ __closure の中にある）。ラムダ式の値の変数も比べない
    for (const k of frame.captureNames ?? []) delete vars[k];
    for (const k of Object.keys(vars)) if (vars[k]?.__type__ === 'CClosure') delete vars[k];
    // 可変長引数（ADR-031）：... の箱（gdb にはない）と va_list（中身は処理系の作り。gdb の側も比べない）は比べない
    for (const k of Object.keys(vars)) if (k === '...' || frame.varTypes?.[k] === 'va_list') delete vars[k];
    // thread・mutex・lock_guard・unique_lock・vector<thread>（中身は処理系の作り。gdb の側も比べない。ADR-048）
    // C の pthread_t・pthread_mutex_t・pthread_cond_t（段階 3）：pthread_create の前の、値の入っていない pthread_t も比べない（型で見分ける）
    for (const k of Object.keys(vars)) if (isSync(vars[k]) || /^pthread_(t|mutex_t|cond_t)\b/.test(frame.varTypes?.[k] ?? '')) delete vars[k];
    const fname = frame.lambda ? 'lambda' : frame.name;   // gdb の main()::{lambda(int, int)#1}::operator() を lambda と読む
    const old = prev.get(key) ?? {};
    const cur = { ...old };
    for (const k of Object.keys(vars).sort()) {
      const s = srepr(vars[k]);
      if (old[k] !== s) changes.push(`${fname}:${k}=${s}`);
      cur[k] = s;
    }
    prev.set(key, cur);
  }
  return changes;
}
