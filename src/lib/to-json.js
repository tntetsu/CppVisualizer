/**
 * to-json.js — トレースの値を、JSON にできる決まった形にする（ADR-028 決定 5・6）
 *
 * トレースの値はエンジンの内部の表現（ポインタは CPtr、配列は印つきの JS 配列、構造体は CStruct など。ADR-002）のままで、
 * それは約束しない。利用者は toJSON・repr・typeName を通して値を読む。ここで作る形は約束する（変えたら MINOR を上げる）。
 *
 * - 箱（配列・構造体・malloc の領域・vector・map）には、エンジンの箱の番号を id として書く。実行を通して同じ番号なので、
 *   イベントをまたいで同じ箱を追える。同じイベントの中で 2 度目からは { type: 'ref', id }
 * - int と double は値では区別しない（どちらも JS の数。型はイベントの types・配列の elemType で）
 * - toJSON・repr は利用者のコードを呼ばない
 * - 画面の言語プロファイル（src/lang/）は読み込まない（BigInt.prototype を書き換えるため。ADR-028 決定 8）
 */
import { CChar, UNINIT, isPtr, isCppString, isCppMap, decodeBytes, pointee, staleRegion } from '../engine/memory.js';
import { typeName as engineTypeName, ptr, VA_SLOT } from '../engine/types.js';
import { charLiteral, pointerText, INVALID, stringStreamText } from '../engine/show.js';
import { iterInfo } from '../engine/iterators.js';

const isBox = (v) => (Array.isArray(v) && !!v.__c) || v?.__type__ === 'CStruct' || isCppMap(v);
const isStructVal = (v) => v?.__type__ === 'CStruct';
const isVectorVal = (v) => Array.isArray(v) && v.__c?.ctype?.kind === 'vector';
const kindOf = (v) => v?.__type__;

/** 数でない double（NaN・Infinity・-Infinity）。JSON の数にできないので文字列で書く */
const nonFinite = (x) => ({ type: 'double', value: Number.isNaN(x) ? 'NaN' : x > 0 ? 'Infinity' : '-Infinity' });

/** 構造体・クラスの名前（C は struct のタグ、C++ はクラスの名前。typedef だけの構造体と pair は別名） */
const className = (t) => t.tag ?? t.alias ?? engineTypeName(t);

/** イテレーターの型の名前（vector<int>::iterator。値からは const_iterator と区別できないので、いつも iterator。ADR-038） */
const iterClass = (it) => `${isCppString(it.cont) ? 'string' : engineTypeName(it.cont.__c.ctype)}::iterator`;

/** イテレーターの C++ の書き方（画面と同じ：→v[1]・→m["b"]・→s{4}・v.end()・使えなくなったら (invalid)。ADR-038・ADR-050） */
function iterRepr(it, v, show) {
  const name = isCppString(it.cont) ? show(it.cont) : it.cont.__c?.name ?? '';
  if (it.end) return `${name}.end()`;
  if (it.invalid) return INVALID;
  if (it.moved) return `${name}.?`;
  if (!it.node) return `→${name}[${it.index}]`;
  return isCppMap(it.cont) ? `→${name}[${show(v.item.fields.first)}]` : `→${name}{${show(v.cont[it.index])}}`;
}

/** 見せかけのアドレス（ADR-002。本物のアドレスとは違うが、実行のたびに同じ） */
const hex = (n) => `0x${n.toString(16)}`;

/** 捕まえられなかった例外の型の名前（エンジンの例外の型は std:: を付ける） */
const exceptionClass = (t) => (t?.kind === 'exc' ? `std::${t.name}` : t ? className(t) : null);

/**
 * 値を JSON の形にする道具を作る。同じ道具で書いた値の中で、同じ箱の 2 度目からは { type: 'ref', id } にする
 * （traceToJSON はイベントごとに 1 つ作る）
 */
export function createEncoder() {
  const done = new Set();   // 書いた箱の番号
  const encode = (v) => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : nonFinite(v);
    if (typeof v === 'bigint') return { type: 'int64', value: String(v) };
    // 組み込みの関数（printf など。呼び出しの callee の値）はエンジンの中では JS の関数：名前だけを書く（JS のソースを出さない）
    if (typeof v === 'function') return { type: 'function', name: v.name };
    if (v === UNINIT) return { type: 'uninit' };
    if (v instanceof CChar) {
      const c = v.code & 0xff;
      return c >= 32 && c < 127 ? { type: 'char', code: v.code, value: String.fromCharCode(c) } : { type: 'char', code: v.code };
    }
    if (isCppString(v)) return { type: 'string', value: decodeBytes(v.bytes) };
    const it = iterInfo(v);   // イテレーター（ADR-038）：指すコンテナ（target）と位置（index。end() は要素の数、使えなくなったら null）
    if (it) return { type: 'iterator', class: iterClass(it), target: encode(it.cont), index: it.index, ...(it.erased ? { erased: true } : {}), ...(it.invalid ? { invalid: true } : {}) };
    if (isPtr(v)) return pointer(v, 'pointer', v.to);
    switch (kindOf(v)) {
      case 'CRef': return isPtr(v.ptr) ? pointer(v.ptr, 'reference', v.to) : encode(v.value);
      case 'CFnPtr':
      case 'JSFunction': return { type: 'function', name: v.name };
      case 'CClosure': return { type: 'lambda', name: v.name };
      case 'CStream':   // 文字列のストリーム（ADR-052 ★4）：中身・読む位置（読めないストリームは null）・状態
        if (Array.isArray(v.bytes)) return { type: 'stringstream', name: v.name, text: decodeBytes(v.bytes), pos: v.pos, eof: v.eof, fail: v.fail };
        return { type: 'stream', name: v.name };
      case 'CManip': return { type: 'manipulator', name: v.name };
      case 'CppException': return { type: 'exception', class: exceptionClass(v.__c?.ctype), message: decodeBytes(v.msg ?? []) };
      // スレッド（ADR-048）：thread は動いているスレッドの見出しの名前か joined・detached・no thread、mutex は持っているスレッド、lock は持つ mutex
      case 'CThread': return { type: 'thread', state: v.state };
      case 'CMutex': return { type: 'mutex', owner: v.owner ?? null };
      case 'CLock': return { type: 'lock', mutex: encode(v.mutex), owns: v.owns, ...(v.more ? { more: v.more.map(encode) } : {}) };
      // 段階 2：condition_variable・future・promise は、画面と同じ見せる文字列（state）
      case 'CSync': return { type: v.kind, state: v.text };
    }
    if (isBox(v)) return box(v);
    return { type: 'unknown' };
  };

  /** 箱（と、箱の中の配列・構造体）。番号を持つのは、変数・malloc の領域そのものの箱だけ */
  const box = (v) => {
    const c = v.__c ?? {};
    const id = c.id ?? null;
    if (id !== null) {
      if (done.has(id)) return { type: 'ref', id };
      done.add(id);
    }
    let out;
    if (isCppMap(v)) {
      out = { type: 'map', class: engineTypeName(c.ctype), entries: v.items.map(p => [encode(p.fields.first), encode(p.fields.second)]) };
    } else if (isVectorVal(v)) {
      out = { type: 'list', class: engineTypeName(c.ctype), items: v.map(encode) };
    } else if (isStructVal(v)) {
      out = { type: 'struct', class: className(c.ctype), attrs: Object.fromEntries(Object.entries(v.fields).map(([k, x]) => [k, encode(x)])) };
    } else {
      out = { type: 'array', elemType: c.ctype?.of ? engineTypeName(c.ctype.of) : null, items: v.map(encode) };
    }
    if (id === null) return out;
    const head = { type: out.type };
    if ('class' in out) head.class = out.class;
    if ('elemType' in out) head.elemType = out.elemType;
    Object.assign(head, { id, region: c.region ?? null });
    if (c.region === 'heap') head.alloc = c.allocKind ?? 'malloc';
    if (typeof c.addr === 'number') head.address = hex(c.addr);
    if (c.freed) head.freed = true;
    if (c.dead) head.dead = true;
    const { type: _t, class: _c, elemType: _e, ...body } = out;
    return { ...head, ...body };
  };

  /** ポインタ・参照：指す箱（target）と、箱の始めからのバイト数（offset）・箱の中の位置の C の書き方（path） */
  const pointer = (p, type, to) => {
    const t = pointee(p);
    const toName = to ? engineTypeName(to) : null;
    if (t.intAddr !== undefined) return { type, to: toName, target: null, address: hex(t.intAddr) };   // 数から作ったポインタ（ADR-048 段階 3）
    if (t.variable !== undefined) {
      const out = { type, to: toName, variable: t.variable, frame: t.frameId ?? null };
      if (p.offset) out.offset = p.offset;   // &x + 1（変数の 1 つ先）
      if (typeof p.base?.addr === 'number') out.address = hex(p.base.addr + p.offset);
      return out;
    }
    const base = p.base;
    const stale = staleRegion(p);   // vector が領域を取り直す前に取ったもの（ADR-050）
    const out = { type, to: toName, target: encode(base), offset: p.offset, path: t.outside || stale ? null : t.path };
    if (stale && !stale.swap) out.invalid = true;
    if (typeof base?.__c?.addr === 'number') out.address = hex(base.__c.addr + p.offset);
    return out;
  };
  return encode;
}

/**
 * トレースの値を、JSON にできる決まった形にする（docs/library.md の「値の JSON の形」）。利用者のコードを呼ばない
 * @param {*} value トレースの値（イベントの env・value・callStack の args）
 * @returns {*}
 */
export function toJSON(value) {
  return createEncoder()(value);
}

/**
 * 値の C の書き方（画面と同じ。'a'・&a[1]・{1, 2, 3}・Point{1, 2}・"hi"・?）。利用者のコード（operator<<）は呼ばない
 * @param {*} value
 * @param {'c'|'cpp'} language どこも指さないポインタを NULL（C）と nullptr（C++）のどちらで書くか
 * @returns {string}
 */
export function reprOf(value, language) {
  const seen = new Set();
  const show = (v) => {
    if (v === undefined) return 'void';
    if (v === null) return language === 'cpp' ? 'nullptr' : 'NULL';
    if (v === UNINIT) return '?';
    if (typeof v === 'boolean' || typeof v === 'bigint') return String(v);
    if (typeof v === 'function') return v.name;
    if (typeof v === 'number') return Number.isNaN(v) ? 'nan' : v === Infinity ? 'inf' : v === -Infinity ? '-inf' : String(v);
    if (v instanceof CChar) return charLiteral(v.code);
    if (isCppString(v)) return JSON.stringify(decodeBytes(v.bytes));
    const it = iterInfo(v);
    if (it) return iterRepr(it, v, show);
    if (isPtr(v)) return pointerText(v);
    switch (kindOf(v)) {
      case 'CRef': return staleRegion(v.ptr) ? pointerText(v.ptr) : show(v.value);
      case 'CStream': return Array.isArray(v.bytes) ? stringStreamText(v) : v.name;
      case 'CFnPtr': case 'JSFunction': case 'CClosure': case 'CManip': return v.name;
      case 'CppException': return `${exceptionClass(v.__c?.ctype)}(${JSON.stringify(decodeBytes(v.msg ?? []))})`;
      case 'CThread': return /^thread /.test(v.state) ? v.state : `(${v.state})`;   // 画面と同じ（ADR-048）
      case 'CMutex': return v.owner ? `locked (${v.owner})` : 'unlocked';
      case 'CLock': return `${v.owns ? 'owns' : 'released'} ${[v.mutex, ...(v.more ?? [])].map(p => pointerText(p).replace(/^&/, '')).join(', ')}`;
      case 'CSync': return v.text;   // 段階 2
    }
    if (isBox(v)) {
      if (seen.has(v)) return '{…}';
      seen.add(v);
      try {
        if (isCppMap(v)) return `{${v.items.map(p => `{${show(p.fields.first)}, ${show(p.fields.second)}}`).join(', ')}}`;
        if (isStructVal(v)) return `${className(v.__c.ctype)}{${Object.values(v.fields).map(show).join(', ')}}`;
        return `{${v.map(show).join(', ')}}`;
      } finally {
        seen.delete(v);
      }
    }
    return String(v);
  };
  return show(value);
}

/**
 * 値の型の名前（int [3]・struct P・int *・char・string・vector<int>・map<string, int>）。
 * 値だけでは型の決まらない数（int か double か・long か long long か）・未初期化・ヌルポインタは null（ADR-028 決定 6）
 * @param {*} value
 * @returns {string|null}
 */
export function typeName(value) {
  if (value === null || value === undefined || value === UNINIT) return null;
  if (typeof value === 'boolean') return 'bool';
  if (typeof value === 'number' || typeof value === 'bigint') return null;
  if (value instanceof CChar) return 'char';
  if (isCppString(value)) return 'string';
  const it = iterInfo(value);
  if (it) return iterClass(it);
  if (isPtr(value) && value.to === VA_SLOT) return 'va_list';   // 可変長引数の ... を指す va_list（ADR-031）
  if (isPtr(value)) return value.to ? engineTypeName(ptr(value.to)) : null;
  switch (kindOf(value)) {
    case 'CRef': return value.to ? `${engineTypeName(value.to)} &` : null;
    case 'CppException': return exceptionClass(value.__c?.ctype);
    case 'CClosure': return 'lambda';
    case 'CThread': return 'thread';   // ADR-048（lock_guard と unique_lock は値では区別できないので null）
    case 'CMutex': return 'mutex';
    case 'CSync': return value.kind === 'condition_variable' ? 'condition_variable' : null;   // 段階 2（future・promise の型引数は値からは分からない）
  }
  // 型の書き方は宣言の型（types）と同じ（C の構造体は struct P、C++ のクラスは Node）
  if (isBox(value)) return value.__c?.ctype ? engineTypeName(value.__c.ctype) : null;
  return null;
}
