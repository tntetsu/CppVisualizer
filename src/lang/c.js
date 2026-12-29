/**
 * lang/c.js — C の言語プロファイル（JSVisualizer のフロントエンドに渡す）
 *
 * JSVisualizer の src/lang/index.js の LanguageProfile の形。値の持ち方は ADR-002（memory.js）。
 * Phase 0 のスパイク：ポインタ・未初期化の値の見せ方は仮のもの（Phase 1 で画面に足すものを決める。docs/phase0-report.md）。
 */
import { cpp } from '@codemirror/lang-cpp';
import { CDebugger, ExecutionError } from '../engine/c-debugger.js';
import { CChar, UNINIT, isPtr, pointee, isCppString, decodeBytes, isCppMap, makePtr, staleRegion } from '../engine/memory.js';
import { charLiteral, pointerText, INVALID, stringStreamText } from '../engine/show.js';
import { isArray, sameType, typeName } from '../engine/types.js';
import { messageToEnglish } from '../engine/messages-en.js';
import { iterInfo } from '../engine/iterators.js';
import { localizeErrorMessage } from 'js-visualizer/src/utils/error-message.js';
import { getLang } from 'js-visualizer/src/i18n.js';

/*
 * long・long long の値は BigInt で持つ（ADR-002）。画面は、値が変わったかを JSON.stringify で比べ、JSON にできないと
 * 「変わった」とみなす。そのため long の配列・構造体が、変わっていない時点でもいつも変わったように見えた。
 * BigInt を数の文字列として JSON にできるようにする（ADR-009 の追記 5d）
 */
if (!Object.hasOwn(BigInt.prototype, 'toJSON')) {
  Object.defineProperty(BigInt.prototype, 'toJSON', { value() { return `${this}n`; }, writable: true, configurable: true });
}

/** エラーの表示欄の文字列を表示言語に合わせる（JavaVisualizer の ADR-006 と同じ仕組み） */
export function localizeCError(message, lang) {
  if (lang !== 'en') return message;
  return messageToEnglish(message) ?? localizeErrorMessage(message, lang);
}

const isArr = (v) => Array.isArray(v) && !!v.__c;
const isStructVal = (v) => v?.__type__ === 'CStruct';

/** 画面から使うデバッガー：解放し忘れを、画面の言語でコンソールに知らせる（ADR-006） */
class CVisualizerDebugger extends CDebugger {
  constructor(source, options = {}) {
    super(source, { ...options, noticeLang: getLang() });
  }
}

/** C++ の参照（ADR-009 の追記 5a）：トレースの時点の参照先の値を持つ。ビューは参照先の値として見せ、メモリのビューは参照先へ矢印を引く */
const isRefVal = (v) => v?.__type__ === 'CRef';
/** vector が領域を取り直す前に取った、要素への参照（ADR-050）：参照先はもうない */
const isStaleRef = (v) => isRefVal(v) && !!staleRegion(v.ptr);
const unref = (v) => (isRefVal(v) ? v.value : v);
/** 配列・構造体・vector・map を指す参照（ビューでは、箱を写して見せずに、その箱への矢印にする） */
const isAggregateRef = (v) => isRefVal(v) && (isArr(v.value) || isStructVal(v.value) || isCppMap(v.value));

/**
 * イテレーターの見せ方（ADR-038）：{ text, ptr }。ptr は矢印にする場所（指す要素。end() は null）。
 * vector・string のイテレーターは、ポインタと同じ値に gen を足したもの。map・set のイテレーターは CNodeIter
 * （記録の写しの中でも、item は cont の中の同じ要素を指す）
 */
function iterView(v, literal) {
  const it = iterInfo(v);
  if (!it) return null;
  const cont = it.cont, name = isCppString(cont) ? literal(cont) : cont.__c?.name ?? '';   // string は名前のない 1 つの値なので中身で書く（"abc"[1]。矢印は引かない）
  if (it.end) return { text: `${name}.end()`, ptr: null };
  if (it.invalid) return { text: INVALID, ptr: null };   // 使えなくなったイテレーター：もう何も指していない（ADR-050）
  if (it.moved) return { text: `${name}.?`, ptr: null };   // swap の前に取ったもの
  if (!it.node) return { text: `→${name}[${it.index}]`, ptr: isCppString(cont) ? null : v };
  if (isCppMap(cont)) {
    const pt = cont.__c.ctype.pair;
    return { text: `→${name}[${literal(v.item.fields.first)}]`, ptr: makePtr(cont, it.index * pt.size, pt) };
  }
  const et = cont.__c.ctype.of;
  return { text: `→${name}{${literal(cont[it.index])}}`, ptr: makePtr(cont, it.index * Math.max(et.size, 1), et) };
}

/**
 * C の値の見せ方（JSVisualizer の ValueModel）を作る。
 * @param {string} nullText どこも指さないポインタの書き方（C は NULL、C++ は nullptr。ADR-009 の追記 5d）
 */
export function makeValueModel(nullText) {
  const m = {
    kind(v) {
      if (isAggregateRef(v) || isStaleRef(v)) return 'string';   // 1 つの値（矢印・(invalid)）
      if (isRefVal(v)) return m.kind(v.value);
      if (v === undefined) return 'undefined';
      if (v === null) return 'none';
      if (v === UNINIT) return 'other';
      switch (typeof v) {
        case 'boolean': return 'bool';
        case 'number':
        case 'bigint': return 'number';
        case 'function': return 'native';
      }
      if (v instanceof CChar) return 'string';
      if (isCppString(v)) return 'string';   // std::string は 1 つの値（"banana"。ADR-009 の追記 5a）
      if (isCppMap(v)) return 'mapping';      // std::map：キー → 値（ADR-009 の追記 5c）
      if (v.__type__ === 'CppException') return 'string';   // out_of_range("…")
      if (v.__type__ === 'CStream') return 'string';   // cout・cin（式評価のビューで cout << x の値）
      if (v.__type__ === 'JSFunction') return 'function';
      if (v.__type__ === 'CFnPtr') return 'string';   // 関数へのポインタ：1 つの値（関数の名前。Phase 6a・ADR-010）
      if (v.__type__ === 'CClosure') return 'string';   // ラムダ式の値：1 つの値（lambda#1。Phase 6b）
      if (v.__type__ === 'CManip') return 'string';   // endl（式評価の cout << endl。これまで [object Object] と書いていた）
      if (v.__type__ === 'CNodeIter') return 'string';   // map・set のイテレーター：1 つの値（矢印。ADR-038）
      if (v.__type__ === 'CThread' || v.__type__ === 'CMutex' || v.__type__ === 'CLock' || v.__type__ === 'CSync') return 'string';   // スレッド・mutex・lock・condition_variable・future・promise（ADR-048）
      if (isPtr(v)) return 'string';   // ポインタは 1 つの値（&a[2] と書く。メモリのビューは pointer で矢印にする）
      if (isArr(v)) return 'sequence';
      if (isStructVal(v)) return 'object';
      return 'other';
    },
    numberValue: (v) => (unref(v) instanceof CChar ? unref(v).code : Number(unref(v))),
    literal(v) {
      if (isAggregateRef(v) || isStaleRef(v)) return pointerText(v.ptr);
      if (isRefVal(v)) return m.literal(v.value);
      if (v === undefined) return 'void';
      if (v === null) return nullText;
      if (v === UNINIT) return '?';
      if (typeof v === 'bigint') return v.toString();
      if (typeof v === 'number') return Number.isInteger(v) || !Number.isFinite(v) ? String(v) : String(v);
      if (typeof v === 'boolean') return String(v);
      if (v instanceof CChar) return charLiteral(v.code);
      if (isCppString(v)) return JSON.stringify(decodeBytes(v.bytes));
      if (v.__type__ === 'CppException') return `${v.__c.ctype.name}(${JSON.stringify(decodeBytes(v.msg))})`;
      if (v.__type__ === 'CStream') return Array.isArray(v.bytes) ? stringStreamText(v) : v.name;   // 文字列のストリームは中身と読む位置（ADR-052）
      if (v.__type__ === 'CFnPtr') return v.name;   // 関数へのポインタ：指す関数の名前（add）
      if (v.__type__ === 'CClosure') return v.name;   // ラムダ式の値：lambda#1（呼んだときのフレームの名前と同じ）
      if (v.__type__ === 'CManip') return v.name;   // endl
      // スレッド（ADR-048）：thread 1・(joined)・(detached)・(no thread)、mutex は unlocked・locked (thread 1)、lock は owns m・released m
      if (v.__type__ === 'CThread') return /^thread /.test(v.state) ? v.state : `(${v.state})`;
      if (v.__type__ === 'CMutex') return v.owner ? `locked (${v.owner})` : 'unlocked';
      if (v.__type__ === 'CLock') return `${v.owns ? 'owns' : 'released'} ${[v.mutex, ...(v.more ?? [])].map(p => pointerText(p).replace(/^&/, '')).join(', ')}`;
      // 段階 2：condition_variable は no waiters・waiting: thread 1、future は ready・waiting (thread 1)・deferred・no state、promise は not set・set
      if (v.__type__ === 'CSync') return v.text;
      const iv = iterView(v, m.literal);   // イテレーター（ADR-038）：→v[1]・→m["b"]・→s{5}・v.end()
      if (iv) return v.paren && iv.text.startsWith('→') ? `(${iv.text})` : iv.text;
      if (isPtr(v)) {
        // 後置の演算子の左のポインタ（エンジンが paren の印を付ける。ADR-006）：&arr[0][1] と読み違えないよう (&arr[0])[1] にする
        const text = pointerText(v);
        return v.paren && /^[&→]/.test(text) ? `(${text})` : text;
      }
      return String(v);
    },
    entries(v) {
      v = unref(v);
      if (isCppMap(v)) return v.items.map(p => [m.literal(p.fields.first), p.fields.second]);
      if (isArr(v)) return v.map((x, i) => [i, x]);
      if (isStructVal(v)) return Object.entries(v.fields);
      return [];
    },
    length(v) {
      v = unref(v);
      if (isCppMap(v)) return v.items.length;
      if (isArr(v)) return v.length;
      if (isStructVal(v)) return Object.keys(v.fields).length;
      return 0;
    },
    label(v) {
      v = unref(v);
      const c = v.__c;
      if (!c) return 'Object';
      const freed = c.freed ? ' (freed)' : c.dead ? ' (dead)' : c.leaked ? ' (not freed)' : '';
      // ヒープの箱は、確保の仕方（malloc・C++ の new・new[]。ADR-009 の追記 5a）
      // スマートポインタが持つ箱（ADR-046）：作った関数（make_unique・make_shared）と、shared_ptr の持ち主の数
      const where = c.region === 'heap' ? `${c.owner && c.maker ? c.maker : c.allocKind ?? 'malloc'} ` : { rodata: 'string literal ' }[c.region] ?? '';
      const owners = c.owner === 'shared' && !c.freed ? ` (use_count ${c.useCount})` : '';
      return `${where}${typeName(c.ctype)}${owners}${freed}`;
    },
    shortLabel(v) {
      return v.__c ? typeName(v.__c.ctype) : 'Object';
    },
    brackets(v) {
      v = unref(v);
      if (isArr(v)) return ['{', '}'];   // C の配列の初期化子の書き方
      if (isStructVal(v)) return [`${typeName(v.__c.ctype)}{`, '}'];
      return ['{', '}'];
    },
    padMapping: false,
    // ── メモリ・オブジェクトのビューの C の見せ方（JSVisualizer の ValueModel の省略できる関数。Phase 1） ──
    /** ポインタの指す先：{ target, key }（箱とその中のマス）か { variable, frame }（変数）。ポインタでなければ null */
    pointer(v) {
      if (isRefVal(v)) v = v.ptr;   // 参照：結び付けた先への矢印
      if (v?.__type__ === 'CLock') v = v.mutex;   // lock_guard・unique_lock：持つ mutex への矢印（ADR-048）
      const iv = iterView(v, m.literal);   // イテレーター（ADR-038）：指す要素への矢印。end() は矢印を描かない
      if (iv) v = iv.ptr;
      if (!isPtr(v) || staleRegion(v)) return null;   // 使えなくなったポインタ・参照は矢印を描かない（ADR-050）
      if (isCppMap(v.base)) {   // map の要素（auto &p : m）：その要素のマス（キー）へ
        const item = v.base.items[Math.floor(v.offset / v.base.__c.ctype.pair.size)];
        return item ? { target: v.base, key: m.literal(item.fields.first) } : null;
      }
      const t = pointee(v);
      if (t.target === null && t.variable === undefined) return null;
      if (t.variable !== undefined) return { variable: t.variable, frame: t.frameId };
      return { target: t.target, key: t.key };
    },
    /** 変数の配列・構造体（スタック・グローバル）は、フレームの中に描く（malloc の領域・文字列リテラルはヒープの側） */
    inFrame: (v) => (isArr(v) || isStructVal(v)) && (v.__c.region === 'stack' || v.__c.region === 'static'),
    /** 配列・構造体の中の配列・構造体（2 次元配列の行・構造体の中の配列）は、別の箱にせず中に描く（C では値として中にある） */
    embedded: (v) => isArr(v) || isStructVal(v),
    /**
     * 配列のビュー（配列タブ・実行トレースの図）での見せ方（ADR-008）：ポインタが配列の箱の要素を指しているとき、
     * その箱と要素の番号。malloc の領域（int *a = malloc(…)）と、関数に渡した配列（int arr[] の引数）を配列として見せ、
     * 途中を指すポインタ（p = a + 2）をマス目の下の印にする。指す型が要素の型と同じときだけ（2 次元配列の行の中・
     * 箱の中の配列は扱わない）。解放した・スコープが終わった箱、配列の外を指すポインタは null
     */
    arrayView(v) {
      // 配列・vector の参照（const vector<int> &v）：その配列そのもの
      if (isRefVal(v) && isArr(v.value) && v.value.__c?.id) return { array: v.value, index: 0 };
      if (!isPtr(v) || !Array.isArray(v.base) || !v.base.__c?.id) return null;
      if (staleRegion(v) || iterInfo(v)?.invalid) return null;   // 使えなくなったもの（ADR-050）
      const c = v.base.__c;
      if (c.freed || c.dead || !isArray(c.ctype) || !sameType(c.ctype.of, v.to)) return null;
      const size = Math.max(v.to.size, 1);
      const index = v.offset / size;
      if (!Number.isInteger(index) || index < 0 || index >= v.base.length) return null;
      return { array: v.base, index };
    },
    /** 同じ配列の箱か（トレースの時点ごとに値を複製するので、JS のオブジェクトとしては別のことがある。箱の番号で比べる） */
    sameArray: (a, b) => a?.__c?.id !== undefined && a.__c.id === b?.__c?.id,
    /** 解放した・スコープが終わった箱（薄く描く） */
    stale: (v) => !!(v?.__c?.freed || v?.__c?.dead),
    // プログラムの終わりに、どこからも指されていないが描く箱（解放し忘れた malloc の領域）と、その見た目（ADR-006 の追記）
    unreachable: (event) => event?.leaked ?? [],
    leaked: (v) => !!v?.__c?.leaked,
    // 派生クラスの箱のフィールドのまとまり（宣言したクラスごと。基底クラスから受け継いだものが先。台帳 XR-008。ADR-011 の追記）。
    // 基底クラスのないクラス・C の構造体は null（まとめない）
    fieldGroups(v) {
      v = unref(v);
      const st = isStructVal(v) ? v.__c?.ctype : null;
      if (!st?.base || !st.fields) return null;
      const groups = [];
      for (const f of st.fields) {
        if (!(f.name in v.fields)) continue;
        const label = f.owner?.tag ?? st.tag;
        if (groups.at(-1)?.label === label) groups.at(-1).keys.push(f.name);
        else groups.push({ label, keys: [f.name] });
      }
      return groups.length ? groups : null;
    },
    // メモリのビューで HEAP でなく Static の小見出しの下に描く箱：文字列リテラル（静的な領域。台帳 XR-003。ADR-005 の追記）
    heapSection: (v) => (v?.__c?.region === 'rodata' ? 'static' : null),
    // メモリのビューの HEAP の箱を並べる鍵：確保した順の番号（#0 が最初に確保した箱。台帳 XR-006。ADR-005 の追記）
    heapOrder: (v) => v?.__c?.id ?? null,
  };
  return m;
}

/** C の値の見せ方 */
export const cValueModel = makeValueModel('NULL');

/**
 * C の言語プロファイルを作る。
 * @param {Object<string, {label: string, code: string}>} samples
 * @param {{ groups?: {label: string, keys: string[]}[], defaultSample?: string }} [opts]
 */
export const createCProfile = (samples, { groups, defaultSample } = {}) => ({
  id: 'c',
  name: 'C',
  Debugger: CVisualizerDebugger,
  ExecutionError,
  editorExtension: () => cpp(),
  supportsInput: true,
  localizeError: localizeCError,
  inputText: {
    ja: { label: '入力（scanf で読みます。空白や改行で区切ります）', placeholder: '例：\n3\n10 20 30' },
    en: { label: 'Input (read with scanf; separate values with spaces or new lines)', placeholder: 'e.g.\n3\n10 20 30' },
  },
  samples,
  sampleGroups: groups ?? [{ label: '─ Samples ─', keys: Object.keys(samples) }],
  defaultSample: defaultSample ?? Object.keys(samples)[0],
  // switch の当てはまった case（CaseMatch）でも行を作る
  traceRowTypes: {
    enter: ['ExpressionStatement', 'IfStatement', 'SwitchStatement', 'BreakStatement', 'ContinueStatement', 'GotoStatement'],   // goto（ADR-049）
    exit:  ['VariableDeclaration', 'AssignmentExpression', 'UpdateExpression', 'ReturnStatement', 'CallExpression', 'CaseMatch', 'LoopBinding',
      'CatchBinding', 'ThrowStatement', 'FieldInit'],
  },
  // 変数の宣言の型（コールスタック・メモリのビューで int x と表示する）。エンジンがフレームに持たせた表を引く
  varType: (name, frame, callStack) => (frame ? frame.varTypes?.[name] : callStack?.[0]?.globalTypes?.[name]) ?? null,
  globalScope: { hideEmpty: true },
  controlFlow: { switchCases: true },
  valueModel: cValueModel,
  // スレッド（ADR-048）：見出しは main・thread 1 (a)（作った順の番号と変数の名前）。メモリのビューの STACK をスレッドごとの段にし、
  // 止まっているスレッドの変数も描く。画面の文言のうち、Go の言葉（ゴルーチン・go 文）で書いたものを C の言葉に差し替える
  // （C の pthread は段階 3。C++ 版は cpp.js が std::thread の言葉に差し替える）
  flowLabel: (f) => f.name,
  flowStacks: true,
  messages: {
    ja: {
      'flow-follow-title': 'ステップのボタンで、このスレッドのイベントだけに止まる（ほかのスレッドのイベントは飛ばす）',
      'race-var': 'データ競合：ほかのスレッドが同期なしで読み書きした（未定義動作）',
      'race-found': 'データ競合',
      'flow-leak': 'main が終わったので途中で止まった',
      'memoryview-flow-not-started': '{line} 行目で pthread_create で作り、まだ動いていない',
    },
    en: {
      'flow-follow-title': 'Step buttons stop only at events of this thread; events of other threads are skipped',
      'race-var': 'Data race: another thread read or wrote it without synchronization (undefined behavior)',
      'race-found': 'Data race',
      'flow-leak': 'stopped in the middle because main returned',
      'memoryview-flow-not-started': 'created by pthread_create at line {line}, not running yet',
    },
  },
  // コード表示の色分け。先頭の 2 つは HTML エスケープの前に順に当てる。文字列を先にして、文字列の中の // をコメントにしない
  syntaxTokens: [
    { cls: 'tok-string',  re: /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')/g },
    { cls: 'tok-comment', re: /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/g },
    { cls: 'tok-number',  re: /\b(0[xX][0-9a-fA-F]+[uUlL]*|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?[uUlLfF]*)\b/g },
    { cls: 'tok-keyword', re: /\b(int|char|short|long|unsigned|signed|float|double|void|_Bool|bool|const|static|extern|struct|union|enum|typedef|sizeof|return|if|else|while|do|for|switch|case|default|break|continue|goto|NULL|true|false)\b/g },
    { cls: 'tok-keyword', re: /(#\s*(?:include|define|ifdef|ifndef|endif|if|else|undef)\b)/g },
  ],
});
