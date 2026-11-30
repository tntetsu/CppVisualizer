/**
 * check.js — 静的な検査（型を付ける・コンパイルエラーを見つける）
 *
 * すべての関数をたどり、式の各ノードに型（node.ctype）を付ける。評価器はこの型で演算を決める
 * （整数の割り算か小数の割り算か・ポインタの演算の倍率・char の表示など）。C の型は静的に決まるので、
 * 評価器が実行のたびに型を調べなくてよい。
 *
 * Phase 0 で見つけるもの（gcc の文面と対にする）：宣言していない名前・関数の引数の数・代入できない左辺・
 * 構造体でないものの . / ->・ないフィールド・ポインタでないものの *・配列でもポインタでもないものの []。
 * 型の合わない代入など、gcc が警告だけで通すものの扱いは Phase 2 で決める（ADR-004 に当たる）。
 */
import { CCompileError } from './errors.js';
import {
  T, ptr, func, isArray, isPointer, isStruct, isInteger, isFloating, isArith, isScalar, isFunc, isVoid,
  promote, usualArith, typeName, gccTypeName, sameType,
} from './types.js';
import { formatIssue, defaultPromotion, FORMAT_FUNCS } from './format-spec.js';
import { BUILTIN_SIGS } from './builtins.js';

/** 配列 → 先頭の要素へのポインタ、関数 → 関数へのポインタ（値として使うときの型） */
export const decay = (t) => (isArray(t) ? ptr(t.of) : isFunc(t) ? ptr(t) : t);

const ALLOCATORS = new Set(['malloc', 'calloc', 'realloc']);

/**
 * まだ対応していない標準ライブラリの関数（使ったら「宣言されていません」でなく「まだ対応していません」と知らせる）。
 * 関数へのポインタを受け取るもの（qsort・bsearch）、ファイル（fopen など）、そのほか入門の後半で使うもの
 */
const UNSUPPORTED_LIBRARY = new Set([
  'qsort', 'bsearch', 'atexit', 'signal',
  'fopen', 'fclose', 'fprintf', 'fscanf', 'fputs', 'fputc', 'fgetc', 'getc', 'putc', 'fread', 'fwrite', 'fseek', 'ftell', 'rewind', 'feof', 'ferror', 'fflush', 'perror', 'remove', 'rename',
  'sscanf', 'vprintf', 'vsprintf', 'gets', 'ungetc',
  'strtok', 'strtol', 'strtoul', 'strtod', 'strtoll', 'atol', 'atoll', 'strdup', 'strncat', 'strspn', 'strcspn', 'strpbrk', 'strerror', 'memcmp', 'memchr',
  'div', 'ldiv', 'llabs', 'getenv', 'system', 'abort',
  'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'log2', 'exp2', 'cbrt', 'hypot', 'trunc', 'lround', 'fmin', 'fmax',
  'isxdigit', 'ispunct', 'isprint', 'iscntrl', 'isgraph',
  'clock', 'difftime', 'localtime', 'strftime', 'assert',
]);

class Checker {
  constructor(ast) {
    this.ast = ast;
    this.globals = new Map();     // name → { kind: 'var'|'func'|'enum', type, value? }
    this.scopes = [];
    this.fn = null;
  }

  error(msg, node, gcc) {
    return new CCompileError(msg, node.loc, gcc);
  }

  lookup(name) {
    for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(name)) return this.scopes[i].get(name);
    return this.globals.get(name) ?? null;
  }

  declare(name, info, node) {
    const scope = this.scopes.at(-1) ?? this.globals;
    const prev = scope.get(name);
    if (prev && !(prev.kind === 'func' && info.kind === 'func')) {
      throw this.error(`${name} はすでに宣言されています`, node, `redeclaration of '${name}' with no linkage`);
    }
    scope.set(name, info);
  }

  run() {
    for (const [name, value] of this.ast.enumConsts) this.globals.set(name, { kind: 'enum', type: T.int, value });
    // 関数は、定義より前で使ってよい（プロトタイプがなくても）。Phase 2 で、宣言の前の呼び出しの扱いを gcc に合わせる
    for (const item of this.ast.body) {
      if (item.type === 'FunctionPrototypes') {
        for (const pr of item.prototypes) if (!this.globals.has(pr.id.name)) this.globals.set(pr.id.name, { kind: 'func', type: pr.ctype, defined: false });
      }
      if (item.type === 'FunctionDeclaration') {
        if (this.globals.get(item.id.name)?.defined) throw this.error(`関数 ${item.id.name} の定義が 2 つあります`, item, `redefinition of '${item.id.name}'`);
        this.globals.set(item.id.name, { kind: 'func', type: item.ctype, defined: true, node: item });
      }
    }
    for (const item of this.ast.body) {
      if (item.type === 'FunctionDeclaration') this.functionDef(item);
      else if (item.type === 'VariableDeclaration') this.varDecl(item);
    }
    const main = this.globals.get('main');
    if (!main?.defined) {
      throw new CCompileError('main 関数がありません（プログラムは main から始まります）', { line: 1, column: 1 }, "undefined reference to `main'");
    }
    // void main：gcc は -Wall で警告（-Wmain）。終了コードが決まらないので止める（ADR-004 の追記）
    if (main.type.ret !== T.int) throw this.error('main 関数は int を返す関数にします（int main(void) と書き、終わりに return 0; を書きます）', main.node, "return type of 'main' is not 'int'");
  }

  functionDef(fn) {
    this.fn = fn;
    this.scopes.push(new Map());
    for (const p of fn.params) this.declare(p.name, { kind: 'var', type: p.ctype, param: true, arrayParam: !!p.arrayParam }, p);
    this.block(fn.body, true);
    this.scopes.pop();
    this.fn = null;
  }

  varDecl(decl) {
    for (const d of decl.declarations) {
      if (isVoid(d.ctype)) throw this.error(`変数 ${d.id.name} の型を void にはできません`, d, `variable or field '${d.id.name}' declared void`);
      if (isStruct(d.ctype) && !d.ctype.fields) {
        throw this.error(`struct ${d.ctype.tag} の中身（フィールド）が定義されていません`, d, `storage size of '${d.id.name}' isn't known`);
      }
      // 初期化子の中では、宣言した変数がもう見える（int x = x; は C では正しいが値は不定）
      // node・local・isStatic：注意（使わない変数など。notices.js）に使う
      // 構文木から循環しないよう、宣言のノードでなく名前と位置を持つ（画面は値を JSON にして比べる。変数を指すポインタは
      // スコープ → 関数 → 構文木をたどる）
      d.binding = { kind: 'var', type: d.ctype, name: d.id.name, loc: d.id.loc, local: !!this.fn, isStatic: !!decl.static };
      this.declare(d.id.name, d.binding, d);
      if (d.init) this.initializer(d.init, d.ctype, d);
    }
  }

  initializer(init, type, d) {
    if (init.initList) {
      if (isArray(type)) {
        let i = 0;
        for (const e of init.elements) {
          if (e.designator?.field) throw this.error('配列の初期化に .名前 = は使えません', e, 'field name not in record or union initializer');
          if (e.designator) i = e.designator.index;
          if (i >= type.length) throw this.error(`配列 ${d.id.name} の初期化子が多すぎます`, e, 'excess elements in array initializer');
          this.initializer(e, type.of, d);
          i++;
        }
        return;
      }
      if (isStruct(type)) {
        let i = 0;
        for (const e of init.elements) {
          if (e.designator?.field) {
            i = type.fields.findIndex(f => f.name === e.designator.field);
            if (i < 0) throw this.error(`${typeName(type)} にフィールド ${e.designator.field} はありません`, e, `'${typeName(type)}' has no member named '${e.designator.field}'`);
          }
          if (i >= type.fields.length) throw this.error(`${typeName(type)} の初期化子が多すぎます`, e, 'excess elements in struct initializer');
          e.field = type.fields[i].name;
          this.initializer(e, type.fields[i].type, d);
          i++;
        }
        return;
      }
      if (init.elements.length !== 1) throw this.error('{ } の中に値が多すぎます', init, 'excess elements in scalar initializer');
      this.initializer(init.elements[0], type, d);
      return;
    }
    if (isArray(type) && init.isString && (type.of === T.char || type.of === T.uchar || type.of === T.schar)) {
      if (init.value.length > type.length) throw this.error(`文字列が配列 ${d.id.name} に入りきりません`, init, 'initializer-string for array of \'char\' is too long');
      init.ctype = init.ctype ?? type;
      return;
    }
    if (isArray(type)) throw this.error(`配列 ${d.id.name} は { … } で初期化します`, init, 'invalid initializer');
    this.expr(init);
    this.sequence(init);
    this.convertible(init, type, init, 'init');
  }

  block(b, functionBody = false) {
    if (!functionBody) this.scopes.push(new Map());
    for (const s of b.body) this.stmt(s);
    if (!functionBody) this.scopes.pop();
  }

  stmt(s) {
    switch (s.type) {
      case 'BlockStatement': this.block(s); return;
      case 'VariableDeclaration': this.varDecl(s); return;
      case 'ExpressionStatement': s.expression.discarded = true; this.expr(s.expression); this.sequence(s.expression); return;
      case 'EmptyStatement': case 'BreakStatement': case 'ContinueStatement': return;
      case 'IfStatement': this.cond(s.test); this.stmt(s.consequent); if (s.alternate) this.stmt(s.alternate); return;
      case 'WhileStatement': this.cond(s.test); this.stmt(s.body); return;
      case 'DoWhileStatement': this.stmt(s.body); this.cond(s.test); return;
      case 'ForStatement':
        this.scopes.push(new Map());
        if (s.init?.type === 'VariableDeclaration') this.varDecl(s.init); else if (s.init) { this.expr(s.init); this.sequence(s.init); }
        if (s.test) this.cond(s.test);
        if (s.update) { this.expr(s.update); this.sequence(s.update); }
        this.stmt(s.body);
        this.scopes.pop();
        return;
      case 'SwitchStatement': {
        const t = this.rvalue(s.discriminant);
        this.sequence(s.discriminant);
        if (!isInteger(t)) throw this.error('switch の ( ) の中は整数にします', s.discriminant, 'switch quantity not an integer');
        const seen = new Set();
        for (const c of s.cases) {
          if (c.test) {
            if (seen.has(c.test.constValue)) throw this.error(`case ${c.test.constValue} が 2 つあります`, c, 'duplicate case value');
            seen.add(c.test.constValue);
          }
          this.scopes.push(new Map());
          for (const x of c.consequent) this.stmt(x);
          this.scopes.pop();
        }
        return;
      }
      case 'ReturnStatement': {
        const ret = this.fn.returnType;
        if (s.argument) {
          const t = this.rvalue(s.argument);
          this.sequence(s.argument);
          if (isVoid(ret) && !isVoid(t)) throw this.error(`void の関数 ${this.fn.id.name} は値を返せません`, s, "'return' with a value, in function returning void");
          if (!isVoid(ret)) this.convertible(s.argument, ret, s.argument, 'return');
        } else if (!isVoid(ret) && this.fn.id.name !== 'main') {
          throw this.error(`関数 ${this.fn.id.name} は値を返す関数です（return のあとに値を書きます）`, s, "'return' with no value, in function returning non-void");
        }
        return;
      }
    }
    throw this.error(`まだ対応していない文です（${s.type}）`, s, `unsupported statement ${s.type}`);
  }

  cond(e) {
    const t = this.rvalue(e);
    this.sequence(e);
    if (!isScalar(t)) throw this.error('条件には数かポインタを書きます', e, 'used struct type value where scalar is required');
  }

  /**
   * 順序の決まっていない書き換え（未定義動作）を見つける：1 つの式の中で、同じ変数を 2 回書き換える・書き換えと別の読み出しを
   * 順序を決めずに行う（i = i++ + 1・i++ + i・a[i] = i++・f(i++, i)）。gcc の -Wsequence-point と同じ考え方で、
   * 名前の変数だけを調べる（ポインタを通した書き換えは調べない）。&&・||・?:・, は左を先に評価するので、その前後は調べない。
   * 本物の gcc は -Wall の警告（operation on 'i' may be undefined）だけで通す（ADR-004。tests/sequence.test.js）
   */
  sequence(full) {
    const none = () => ({ r: new Set(), w: new Set() });
    const union = (...xs) => {
      const o = none();
      for (const x of xs) { x.r.forEach(n => o.r.add(n)); x.w.forEach(n => o.w.add(n)); }
      return o;
    };
    const conflict = (name, at) => this.error(
      `1 つの式の中で、変数 ${name} の書き換えと、${name} のほかの読み書きの順序が決まっていません（C ではどちらが先かが決まっていないので、結果が決まりません。2 つの文に分けます）`,
      at, `operation on '${name}' may be undefined`);
    /** 順序の決まっていない 2 つの部分を合わせる */
    const unseq = (at, ...parts) => {
      for (let i = 0; i < parts.length; i++) {
        for (let j = 0; j < parts.length; j++) {
          if (i === j) continue;
          for (const n of parts[i].w) if (parts[j].w.has(n) || parts[j].r.has(n)) throw conflict(n, at);
        }
      }
      return union(...parts);
    };
    const isVar = (e) => e.type === 'Identifier' && e.lvalue;
    /** 左辺値の式のうち、場所を決めるために評価する部分（a[i] の a と i。x 自身は読まない） */
    const place = (e) => {
      if (isVar(e)) return none();
      if (e.type === 'MemberExpression') {
        if (e.computed) return unseq(e, val(e.object), val(e.property));
        return e.arrow ? val(e.object) : place(e.object);
      }
      if (e.type === 'UnaryExpression' && e.operator === '*') return val(e.argument);
      return val(e);
    };
    /** 書き換え（代入・++）：場所の部分と、右辺と、自分の書き込み */
    const write = (e, target, rhs) => {
      const parts = unseq(e, place(target), rhs);
      if (isVar(target)) {
        if (parts.w.has(target.name)) throw conflict(target.name, e);
        parts.w.add(target.name);
      }
      return parts;
    };
    const val = (e) => {
      switch (e.type) {
        case 'Identifier': return isVar(e) ? { r: new Set([e.name]), w: new Set() } : none();
        case 'Literal': case 'SizeofExpression': return none();
        case 'UnaryExpression': return e.operator === '&' ? place(e.argument) : val(e.argument);
        case 'UpdateExpression': return write(e, e.argument, none());
        case 'AssignmentExpression': return write(e, e.left, val(e.right));
        case 'BinaryExpression': return unseq(e, val(e.left), val(e.right));
        case 'MemberExpression': return e.computed ? unseq(e, val(e.object), val(e.property)) : val(e.object);
        case 'CastExpression': return val(e.argument);
        case 'LogicalExpression': return union(val(e.left), val(e.right));
        case 'SequenceExpression': return union(...e.expressions.map(val));
        case 'ConditionalExpression': return union(val(e.test), val(e.consequent), val(e.alternate));
        case 'CallExpression': return unseq(e, val(e.callee), ...e.arguments.map(val));
      }
      return none();
    };
    val(full);
  }

  /** printf・sprintf・scanf などの書式が文字列リテラルなら、引数の型と照らし合わせる（format-spec.js） */
  formatArgs(e, ff) {
    const fmt = e.arguments[ff.fmt];
    const rest = e.arguments.slice(ff.fmt + 1);
    const orig = rest.map(a => decay(a.ctype));
    const types = ff.kind === 'printf' ? orig.map(defaultPromotion) : orig;
    const issue = formatIssue(e.callee.builtin, fmt.value, types, rest, orig);
    if (issue) throw this.error(issue.ja, fmt, issue.en);
  }

  /** 値として使う式の型（配列・関数は decay した型） */
  rvalue(e) {
    return decay(this.expr(e));
  }

  /**
   * 型 from の値を、型 to に（代入・初期化・引数・戻り値で）変換できるか。
   * 型の違うポインタ・ポインタと整数の間は、gcc 13 は警告だけで通すが、gcc 14 からはエラー（-Wincompatible-pointer-types・
   * -Wint-conversion）。エンジンも止め、gcc の文面にする（ADR-004 の追記、Phase 2）
   * @param {{ index: number, fn: string }} [arg] 引数のとき：何番目か（1 から）と関数の名前
   */
  convertible(e, to, at, what, arg) {
    const from = decay(e.ctype);
    if (isArray(e.ctype) && !e.isString) e.showDecayed = true;   // 先頭の要素へのポインタとして見せる（ADR-006）
    if (isPointer(to) && isPointer(from) && isVoid(from.to)) {
      // void * → T *：malloc などの戻り値なら、確保する領域の型にする（memory.js）
      let c = e;
      while (c.type === 'CastExpression') c = c.argument;
      if (c.type === 'CallExpression' && c.callee.type === 'Identifier' && ALLOCATORS.has(c.callee.name)) c.allocType = to.to;
      return;
    }
    if (isArith(to) && isArith(from)) return;
    if (isPointer(to) && isPointer(from) && (isVoid(to.to) || sameType(to, from))) return;
    if (isPointer(to) && isInteger(from) && isNullConstant(e)) return;
    if (to === T.bool && isPointer(from)) return;
    if (isStruct(to) && from === to) return;
    const g = (t) => `'${gccTypeName(t)}'`;
    const verb = { init: '初期化', return: 'return', arg: '引数に渡すこと', assign: '代入' }[what];
    const head = { init: `initialization of ${g(to)} from`, assign: `assignment to ${g(to)} from` }[what];
    const intPtr = isPointer(to) && isInteger(from) ? 'pointer from integer' : isInteger(to) && isPointer(from) ? 'integer from pointer' : null;
    if (isPointer(to) && isPointer(from)) {
      throw this.error(`${typeName(from)} の値を ${typeName(to)} に${verb === 'return' ? 'して返すこと' : verb}はできません（指す先の型が違います）`, at,
        what === 'arg' ? `passing argument ${arg.index} of '${arg.fn}' from incompatible pointer type`
          : what === 'return' ? `returning ${g(from)} from a function with incompatible return type ${g(to)}`
            : `${head} incompatible pointer type ${g(from)}`);
    }
    if (intPtr) {
      const hint = isPointer(to) ? '（アドレスを入れるには & を付けます）' : '（指す先の値を使うには * を付けます）';
      throw this.error(`${typeName(from)} の値を ${typeName(to)} に${verb === 'return' ? 'して返すこと' : verb}はできません${hint}`, at,
        what === 'arg' ? `passing argument ${arg.index} of '${arg.fn}' makes ${intPtr} without a cast`
          : what === 'return' ? `returning ${g(from)} from a function with return type ${g(to)} makes ${intPtr} without a cast`
            : `${head} ${g(from)} makes ${intPtr} without a cast`);
    }
    throw this.error(`${typeName(from)} の値を ${typeName(to)} に${verb === 'return' ? 'して返すこと' : verb}はできません`, at,
      what === 'arg' ? `incompatible type for argument ${arg.index} of '${arg.fn}'` : `incompatible types when ${what === 'return' ? 'returning' : what === 'init' ? 'initializing' : 'assigning to'} type ${g(to)} from type ${g(from)}`);
  }

  lvalue(e, op) {
    this.expr(e);
    if (!e.lvalue || isArray(e.ctype) || isFunc(e.ctype)) {
      const what = isArray(e.ctype) ? '配列そのものには代入できません（要素に 1 つずつ代入するか、strcpy などを使います）' : '左辺には変数・配列の要素など、値を入れられる場所を書きます';
      const gcc = isArray(e.ctype) ? `assignment to expression with array type` : op === '=' ? 'lvalue required as left operand of assignment' : op === '++' || op === '--' ? `lvalue required as ${op === '++' ? 'increment' : 'decrement'} operand` : 'lvalue required as left operand of assignment';
      throw this.error(what, e, gcc);
    }
    return e.ctype;
  }

  /** 式の型を求めて e.ctype に入れる */
  expr(e) {
    const t = this.exprType(e);
    e.ctype = t;
    return t;
  }

  exprType(e) {
    switch (e.type) {
      case 'Literal':
        if (e.isString) e.lvalue = true;
        return e.ctype;
      case 'Identifier': {
        const info = this.lookup(e.name);
        if (!info) {
          if (BUILTIN_SIGS[e.name]) return this.builtinType(e);
          if (UNSUPPORTED_LIBRARY.has(e.name)) {
            const err = this.error(`標準ライブラリの関数 ${e.name} は、まだ対応していません`, e, `the standard library function '${e.name}' is not supported yet`);
            err.unsupported = true;
            throw err;
          }
          throw this.error(`${e.name} が宣言されていません`, e, `'${e.name}' undeclared${this.fn ? ' (first use in this function)' : ' here (not in a function)'}`);
        }
        if (info.kind === 'enum') { e.enumValue = info.value; return T.int; }
        if (info.kind === 'func') { e.funcName = e.name; return info.type; }
        e.binding = info;   // どの宣言の名前か（notices.js が使う）
        e.lvalue = true;
        return info.type;
      }
      case 'MemberExpression': {
        e.object.postfixOperand = true;   // 値を見せるときにかっこを付ける（ADR-006。interpreter.js の CRecorder）
        if (e.computed) {
          let a = this.rvalue(e.object), i = this.rvalue(e.property);
          if (isInteger(a) && isPointer(i)) { [a, i] = [i, a]; e.swapped = true; }
          if (!isPointer(a)) throw this.error('[ ] は配列かポインタに付けます', e, 'subscripted value is neither array nor pointer nor vector');
          if (!isInteger(i)) throw this.error('配列の添字は整数にします', e.property, 'array subscript is not an integer');
          e.lvalue = true;
          return a.to;
        }
        let st = this.expr(e.object);
        if (e.arrow) {
          st = decay(st);
          if (!isPointer(st) || !isStruct(st.to)) throw this.error(`-> は構造体へのポインタに付けます（${typeName(st)} には付けられません）`, e, `invalid type argument of '->' (have '${typeName(st)}')`);
          st = st.to;
        } else if (!isStruct(st)) {
          if (isPointer(st) && isStruct(st.to)) {
            const objText = this.ast.source.slice(e.object.range[0], e.object.range[1]);
            throw this.error(`${objText} はポインタです。ポインタが指す構造体のフィールドは -> で書きます（${objText}->${e.property.name}）`, e,
              `'${objText}' is a pointer; did you mean to use '->'?`);
          }
          throw this.error('. は構造体に付けます', e, `request for member '${e.property.name}' in something not a structure or union`);
        }
        if (!st.fields) throw this.error(`${typeName(st)} の中身が定義されていません`, e, `invalid use of undefined type '${typeName(st)}'`);
        const f = st.fields.find(x => x.name === e.property.name);
        if (!f) throw this.error(`${typeName(st)} にフィールド ${e.property.name} はありません`, e.property, `'${typeName(st)}' has no member named '${e.property.name}'`);
        e.field = f;
        e.lvalue = e.arrow || e.object.lvalue;
        return f.type;
      }
      case 'CallExpression': return this.call(e);
      case 'UnaryExpression': {
        const op = e.operator;
        if (op === '&') {
          const t = this.expr(e.argument);
          if (!e.argument.lvalue && !isFunc(t)) throw this.error('& は変数・配列の要素などに付けます', e, 'lvalue required as unary \'&\' operand');
          return ptr(t);
        }
        const t = this.rvalue(e.argument);
        if (op === '*') {
          if (!isPointer(t)) throw this.error(`* はポインタに付けます（${typeName(t)} には付けられません）`, e, `invalid type argument of unary '*' (have '${typeName(t)}')`);
          if (isVoid(t.to)) throw this.error('void * のポインタの先は読めません（型を付けたポインタにします）', e, "dereferencing 'void *' pointer");
          e.lvalue = true;
          return t.to;
        }
        if (op === '!') {
          if (!isScalar(t)) throw this.error('! は数かポインタに付けます', e, "wrong type argument to unary exclamation mark");
          return T.int;
        }
        if (!isArith(t) || (op === '~' && !isInteger(t))) throw this.error(`${op} は数に付けます`, e, `wrong type argument to ${op === '~' ? 'bit-complement' : 'unary ' + (op === '-' ? 'minus' : 'plus')}`);
        return promote(t);
      }
      case 'UpdateExpression': {
        if (!e.prefix) e.argument.postfixOperand = true;
        const t = this.lvalue(e.argument, e.operator);
        if (!isArith(t) && !isPointer(t)) throw this.error(`${e.operator} は数かポインタの変数に付けます`, e, `wrong type argument to ${e.operator === '++' ? 'increment' : 'decrement'}`);
        return t;
      }
      case 'AssignmentExpression': {
        const lt = this.lvalue(e.left, e.operator);
        const rt = this.rvalue(e.right);
        if (e.operator === '=') {
          this.convertible(e.right, lt, e, 'assign');
        } else {
          const op = e.operator.slice(0, -1);
          e.opType = this.binaryType(op, lt, rt, e);
        }
        return lt;
      }
      case 'BinaryExpression': {
        const a = this.rvalue(e.left), b = this.rvalue(e.right);
        return this.binaryType(e.operator, a, b, e);
      }
      case 'LogicalExpression': {
        const a = this.rvalue(e.left), b = this.rvalue(e.right);
        if (!isScalar(a) || !isScalar(b)) throw this.error(`${e.operator} の両側は数かポインタにします`, e, `invalid operands to binary ${e.operator}`);
        return T.int;
      }
      case 'ConditionalExpression': {
        this.cond(e.test);
        const a = this.rvalue(e.consequent), b = this.rvalue(e.alternate);
        if (isArith(a) && isArith(b)) return usualArith(a, b);
        if (isPointer(a) && (isPointer(b) || isNullConstant(e.alternate))) return a;
        if (isPointer(b) && isNullConstant(e.consequent)) return b;
        if (a === b) return a;
        throw this.error('? : の 2 つの値の型が合いません', e, 'type mismatch in conditional expression');
      }
      case 'CastExpression': {
        const from = this.rvalue(e.argument);
        const to = e.targetType;
        if (isVoid(to)) return to;
        if (!isScalar(to)) throw this.error(`${typeName(to)} へのキャストはできません`, e, 'conversion to non-scalar type requested');
        if (!isScalar(from)) throw this.error(`${typeName(from)} の値はキャストできません`, e, `aggregate value used where ${isFloating(to) ? 'a floating-point' : 'an integer'} was expected`);
        if (isFloating(to) && isPointer(from) || isPointer(to) && isFloating(from)) throw this.error('ポインタと小数は変換できません', e, `pointer value used where a floating-point was expected`);
        const c = e.argument.type === 'CallExpression' ? e.argument : null;
        if (c && isPointer(to) && c.callee.type === 'Identifier' && ALLOCATORS.has(c.callee.name)) c.allocType = to.to;
        return to;
      }
      case 'SizeofExpression': {
        const t = e.argType ?? this.expr(e.argument);
        if (isFunc(t) || isVoid(t)) throw this.error('関数・void には sizeof を使えません', e, "invalid application of 'sizeof' to a void type");
        if (isStruct(t) && !t.fields) throw this.error(`${typeName(t)} の中身が定義されていません`, e, `invalid application of 'sizeof' to incomplete type '${typeName(t)}'`);
        e.sizeValue = t.size;
        return T.ulong;
      }
      case 'SequenceExpression': {
        let t = T.void;
        for (const x of e.expressions) t = this.rvalue(x);
        return t;
      }
      case 'ArrayExpression':
        throw this.error('{ … } は宣言の初期化だけで使えます', e, 'expected expression before \'{\' token');
    }
    throw this.error(`まだ対応していない式です（${e.type}）`, e, `unsupported expression ${e.type}`);
  }

  binaryType(op, a, b, e) {
    const bad = () => this.error(`${typeName(a)} と ${typeName(b)} には ${op} を使えません`, e,
      `invalid operands to binary ${op} (have '${typeName(a)}' and '${typeName(b)}')`);
    switch (op) {
      case '+':
        if (isPointer(a) && isInteger(b)) return a;
        if (isInteger(a) && isPointer(b)) return b;
        if (isArith(a) && isArith(b)) return usualArith(a, b);
        throw bad();
      case '-':
        if (isPointer(a) && isInteger(b)) return a;
        if (isPointer(a) && isPointer(b)) return T.long;
        if (isArith(a) && isArith(b)) return usualArith(a, b);
        throw bad();
      case '*': case '/':
        if (isArith(a) && isArith(b)) return usualArith(a, b);
        throw bad();
      case '%': case '&': case '|': case '^':
        if (isInteger(a) && isInteger(b)) return usualArith(a, b);
        throw bad();
      case '<<': case '>>':
        if (isInteger(a) && isInteger(b)) return promote(a);
        throw bad();
      case '<': case '>': case '<=': case '>=': case '==': case '!=':
        if ((op === '==' || op === '!=') && (e.left?.isString || e.right?.isString)) {
          throw this.error('文字列を == で比べると、中身ではなく置き場所（アドレス）を比べます。中身を比べるには strcmp を使います（strcmp(s, "abc") == 0）', e,
            'comparison with string literal results in unspecified behavior');
        }
        if (isArith(a) && isArith(b)) { e.cmpType = usualArith(a, b); return T.int; }
        if (isPointer(a) && isPointer(b)) return T.int;
        if ((op === '==' || op === '!=') && (isPointer(a) && isInteger(b) && isNullConstant(e.right) || isPointer(b) && isInteger(a) && isNullConstant(e.left))) return T.int;
        throw bad();
    }
    throw bad();
  }

  builtinType(e) {
    e.builtin = e.name;
    const s = BUILTIN_SIGS[e.name];
    const header = s.header;
    if (header && !this.ast.includes.includes(header)) {
      throw this.error(`${e.name} を使うには #include <${header}> が必要です`, e, `implicit declaration of function '${e.name}'`);
    }
    return func(s.ret, s.params, !!s.variadic);
  }

  call(e) {
    if (e.callee.type !== 'Identifier') throw this.error('関数の名前を呼び出してください（関数へのポインタはまだ対応していません）', e, 'called object is not a function or function pointer');
    const ft = this.expr(e.callee);
    if (!isFunc(ft)) throw this.error(`${e.callee.name} は関数ではありません`, e, `called object '${e.callee.name}' is not a function or function pointer`);
    const n = e.arguments.length, np = ft.params.length;
    if (n < np || (n > np && !ft.variadic)) {
      throw this.error(`関数 ${e.callee.name} の引数の数が合いません（${np} 個のところに ${n} 個）`, e, `too ${n < np ? 'few' : 'many'} arguments to function '${e.callee.name}'`);
    }
    e.arguments.forEach((a, i) => {
      this.rvalue(a);
      if (isArray(a.ctype) && !a.isString) a.showDecayed = true;   // 可変長の引数（printf の %s）も、渡るのは先頭のポインタ
      if (i < np) this.convertible(a, ft.params[i], a, 'arg', { index: i + 1, fn: e.callee.name });
    });
    if (e.callee.builtin === 'scanf') e.scanfTypes = e.arguments.slice(1).map(a => decay(a.ctype));
    const ff = FORMAT_FUNCS[e.callee.builtin];
    if (ff && e.arguments[ff.fmt]?.isString) this.formatArgs(e, ff);
    return ft.ret;
  }
}

/** ヌルポインタの定数（0・NULL）か */
export function isNullConstant(e) {
  let c = e;
  while (c.type === 'CastExpression' && (isInteger(c.targetType) || isPointer(c.targetType) && isVoid(c.targetType.to))) c = c.argument;
  return c.type === 'Literal' && isInteger(c.ctype) && Number(c.value) === 0;
}

/** AST に型を付け、コンパイルエラーを見つける */
export function check(ast) {
  new Checker(ast).run();
  return ast;
}
