/**
 * types.js — C の型（ADR-002）
 *
 * 型の大きさと並び（アラインメント）は x86-64 の Linux の gcc と同じ LP64：
 * char 1・short 2・int 4・long 8・long long 8・ポインタ 8・float 4・double 8。char は符号付き。
 * これで sizeof・構造体の大きさ（パディング）を本物と比べられる。
 *
 * 型のオブジェクトは不変（作ったあとは変えない。構造体は定義が済むまで fields を足す）。クラスのインスタンスで、
 * `__type__` を持たないので、共通コアの deepClone は複製せずに参照を保つ。
 */

export class CType {
  constructor(kind, props = {}) {
    this.kind = kind;
    Object.assign(this, props);
  }

  /**
   * JSON にするときは型の名前（struct Node の中の struct Node * のように、型は循環しうる）。
   * 画面は変数の値を JSON にして変わったかを比べるので、ポインタの値が JSON にできないと、いつも「変わった」になる
   */
  toJSON() {
    return typeName(this);
  }
}

const INT_INFO = {
  //          size signed rank
  bool:      [1, false, 0],
  char:      [1, true, 1],
  schar:     [1, true, 1],
  uchar:     [1, false, 1],
  short:     [2, true, 2],
  ushort:    [2, false, 2],
  int:       [4, true, 3],
  uint:      [4, false, 3],
  long:      [8, true, 4],
  ulong:     [8, false, 4],
  llong:     [8, true, 5],
  ullong:    [8, false, 5],
};
const INT_NAMES = {
  bool: '_Bool', char: 'char', schar: 'signed char', uchar: 'unsigned char', short: 'short', ushort: 'unsigned short',
  int: 'int', uint: 'unsigned int', long: 'long', ulong: 'unsigned long', llong: 'long long', ullong: 'unsigned long long',
};

/** 基本の型（同じ種類は同じオブジェクト） */
export const T = {};
for (const [k, [size, signed, rank]] of Object.entries(INT_INFO)) {
  T[k] = Object.freeze(new CType(k, { size, align: size, signed, rank, integer: true, name: INT_NAMES[k] }));
}
T.float = Object.freeze(new CType('float', { size: 4, align: 4, floating: true, name: 'float' }));
T.double = Object.freeze(new CType('double', { size: 8, align: 8, floating: true, name: 'double' }));
T.void = Object.freeze(new CType('void', { size: 1, align: 1, name: 'void' }));
// C++ の入出力のストリーム（ADR-009）：cout・cerr は ostream、cin は istream、endl は書き方の指定（manipulator）
T.ostream = Object.freeze(new CType('stream', { size: 8, align: 8, name: 'std::ostream', dir: 'out' }));
T.istream = Object.freeze(new CType('stream', { size: 8, align: 8, name: 'std::istream', dir: 'in' }));
T.manip = Object.freeze(new CType('manip', { size: 8, align: 8, name: 'std::ostream& (*)(std::ostream&)' }));
export const isStream = (t) => t?.kind === 'stream';
// C++ の std::string（ADR-009 の追記 5a）：値の型（写すと中身も写る）。大きさは libstdc++ と同じ 32 バイト
T.string = Object.freeze(new CType('string', { size: 32, align: 8, name: 'string' }));
export const isStringType = (t) => t === T.string;
// C++ の auto（初期化子の型から決める。ADR-009 の追記 5a）。静的な検査が決めた型に置き換える
T.auto = Object.freeze(new CType('auto', { size: 0, align: 1, name: 'auto' }));
export const isAuto = (t) => t === T.auto || (t?.kind === 'ref' && t.to === T.auto);

const refCache = new Map();
/** C++ の参照の型（int &・const int &。ADR-009 の追記 5a）。大きさは参照する型と同じ（sizeof(r) は sizeof(int)） */
export function ref(to, isConst = false) {
  const key = to;
  let m = refCache.get(key);
  if (!m) refCache.set(key, (m = {}));
  const k = isConst ? 'c' : 'm';
  if (!m[k]) m[k] = Object.freeze(new CType('ref', { to, isConst, size: to.size, align: to.align }));
  return m[k];
}
export const isRef = (t) => t?.kind === 'ref';

const ptrCache = new WeakMap();
/** to を指すポインタの型 */
export function ptr(to) {
  let p = ptrCache.get(to);
  if (!p) {
    p = Object.freeze(new CType('ptr', { to, size: 8, align: 8 }));
    ptrCache.set(to, p);
  }
  return p;
}

/** 要素 of・長さ length（不明は null。int a[] の引数・初期化子で決まる前）の配列の型 */
export function array(of, length) {
  return Object.freeze(new CType('array', { of, length, size: length == null ? 0 : of.size * length, align: of.align }));
}

/** 関数の型 */
export function func(ret, params, variadic = false) {
  return Object.freeze(new CType('func', { ret, params, variadic, size: 1, align: 1 }));
}

/**
 * 構造体の型。定義（フィールド）は defineStruct で足す（struct Node の中で struct Node * を使えるように、先に作る）。
 * @param {string|null} tag struct のタグ（struct Node の Node）。無名なら null
 */
export function struct(tag) {
  return new CType('struct', { tag, alias: null, fields: null, size: 0, align: 1 });
}

/** 構造体のフィールドを決め、各フィールドの位置（パディングを含む）と大きさを計算する */
export function defineStruct(st, fields) {
  let off = 0;
  let align = 1;
  st.fields = fields.map(({ name, type }) => {
    off = alignUp(off, type.align);
    const f = { name, type, offset: off };
    off += type.size;
    align = Math.max(align, type.align);
    return f;
  });
  st.align = align;
  st.size = alignUp(off, align) || 0;
  return st;
}

const alignUp = (n, a) => Math.ceil(n / a) * a;

export const isInteger = (t) => !!t?.integer;
export const isFloating = (t) => !!t?.floating;
export const isArith = (t) => isInteger(t) || isFloating(t);
export const isPointer = (t) => t?.kind === 'ptr';
export const isArray = (t) => t?.kind === 'array';
export const isStruct = (t) => t?.kind === 'struct';
export const isFunc = (t) => t?.kind === 'func';
export const isVoid = (t) => t?.kind === 'void';
export const isScalar = (t) => isArith(t) || isPointer(t);
export const isCharType = (t) => t === T.char || t === T.schar || t === T.uchar;
/** 64 ビットの整数（値を BigInt で持つ） */
export const isWide = (t) => isInteger(t) && t.size === 8;

/** 整数の昇格（int より小さい整数は int に） */
export function promote(t) {
  if (isInteger(t) && t.rank < T.int.rank) return T.int;
  return t;
}

/** 算術の通常の変換（2 項の演算の型） */
export function usualArith(a, b) {
  if (a === T.double || b === T.double) return T.double;
  if (a === T.float || b === T.float) return T.float;
  a = promote(a); b = promote(b);
  if (a === b) return a;
  if (a.signed === b.signed) return a.rank >= b.rank ? a : b;
  const [u, s] = a.signed ? [b, a] : [a, b];
  if (u.rank >= s.rank) return u;
  if (s.size > u.size) return s;
  return unsignedOf(s);
}

export function unsignedOf(t) {
  return { char: T.uchar, schar: T.uchar, short: T.ushort, int: T.uint, long: T.ulong, llong: T.ullong }[t.kind] ?? t;
}

/** 同じ型か（ポインタ・配列は中身まで比べる） */
export function sameType(a, b) {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'ptr') return sameType(a.to, b.to);
  if (a.kind === 'array') return sameType(a.of, b.of) && (a.length == null || b.length == null || a.length === b.length);
  return false;
}

/**
 * 型の書き方（gdb・gcc の書き方）。name を渡すと宣言の形（int *p・int a[5]・char *argv[]）にする。
 * 構造体は、typedef の名前があればそれ（Point）、なければ struct Node。
 */
export function typeName(t, name = '') {
  const inner = (s) => (s ? ` ${s}` : '');
  switch (t.kind) {
    case 'ptr': {
      const n = t.to.kind === 'array' || t.to.kind === 'func' ? `(*${name})` : `*${name}`;
      return typeName(t.to, n).replace(/ \*/, ' *');
    }
    case 'array': return typeName(t.of, `${name}[${t.length ?? ''}]`);
    case 'func': return typeName(t.ret, `${name}(${t.params.map(p => typeName(p)).join(', ')}${t.variadic ? ', ...' : ''})`);
    case 'struct': return `${t.alias ?? (t.tag ? `struct ${t.tag}` : 'struct {...}')}${inner(name)}`;
    case 'ref': return `${t.isConst ? 'const ' : ''}${typeName(t.to)} &${name}`;
    default: return `${t.name}${inner(name)}`;
  }
}

const GCC_INT_NAMES = {
  short: 'short int', ushort: 'short unsigned int', long: 'long int', ulong: 'long unsigned int',
  llong: 'long long int', ullong: 'long long unsigned int',
};

/** gcc の診断の型の書き方（long は 'long int'、unsigned long は 'long unsigned int'。ほかは typeName と同じ） */
export function gccTypeName(t, name = '') {
  if (t.kind === 'ptr') {
    const n = t.to.kind === 'array' || t.to.kind === 'func' ? `(*${name})` : `*${name}`;
    return gccTypeName(t.to, n).replace(/ \*/, ' *');
  }
  if (t.kind === 'array') return gccTypeName(t.of, `${name}[${t.length ?? ''}]`);
  if (GCC_INT_NAMES[t.kind]) return `${GCC_INT_NAMES[t.kind]}${name ? ` ${name}` : ''}`;
  return typeName(t, name);
}
