/**
 * structure.js — 文の形の誤りを、gcc と同じ順・同じ文面で見つける（Phase 2。ADR-001 の追記）
 *
 * `@lezer/cpp` が誤りを見つけたときだけ使う。誤りのノードの位置からは、gcc の文面を選びにくい誤り
 * （for (…; i++ { の「)」の忘れ・if x > 0)・case 1 の「:」の忘れ・余分な「}」など）がある。そこで、
 * プログラムを先頭から gcc の構文解析と同じ形で読み、最初に形の合わない所を返す：
 *   関数の外：宣言・関数の定義（中身は飛ばす）。文の語（return など）が来たら誤り
 *   関数の中：{ 文… }・if (式) 文 [else 文]・while (式) 文・do 文 while (式);・for (… ; … ; …) 文・switch (式) 文・
 *            case 式:・default:・break;・continue;・return [式];・goto 名前;・名前: 文・宣言・式;
 * 式は ExprParser で読む（式の中の誤りは、その説明がそのまま gcc の文面になっている）。
 * 分からない形（関数へのポインタの宣言など）に出会ったら、何も言わずにやめる（null）。
 * 正しいプログラムを誤りとしないことを、tests/structure.test.js が全サンプル・全比較ケースで確かめる。
 */
import { Ctx, ExprParser, quoteTok, TYPE_WORDS, STDARG_INCLUDE } from './parse.js';
import { tokenize, LexError } from './lexer.js';
import { CSyntaxError } from './errors.js';
import { T } from './types.js';

const STORAGE = new Set(['static', 'extern', 'register', 'auto', 'inline', 'typedef']);
const STMT_WORDS = new Set(['if', 'else', 'while', 'do', 'for', 'switch', 'case', 'default', 'break', 'continue', 'return', 'goto']);
/** gcc が「前の字句の直後」で知らせる字句（ほかは次の字句の位置で知らせる） */
const AFTER_PREV = new Set([';', ')', ']']);

class Bail { }

class StructureReader {
  constructor(source, pm) {
    // 前処理の行は空白にする（位置と改行は保つ）
    this.src = source.replace(/^[ \t]*#.*$/gm, (l) => ' '.repeat(l.length));
    this.ctx = new Ctx(this.src, pm);
    this.toks = tokenize(this.src);
    this.i = 0;
    // typedef の名前を先に集める（キャストの (Node *) を式として読み違えないように）
    for (let k = 0; k < this.toks.length; k++) {
      if (this.toks[k].v !== 'typedef') continue;
      let depth = 0, last = null;
      for (let j = k + 1; j < this.toks.length; j++) {
        const t = this.toks[j];
        if (t.t === 'op' && '({['.includes(t.v)) depth++;
        else if (t.t === 'op' && ')}]'.includes(t.v)) depth--;
        else if (depth === 0 && t.v === ';' && t.t === 'op') break;
        else if (depth === 0 && t.t === 'id') last = t.v;
      }
      if (last) this.ctx.typedefs.set(last, T.int);
    }
    // 型と同じ名前の変数・引数（node node = &s;・int bool = 3;。台帳 XR-070）：名前が型か変数かはブロックごとに変わる。ここでは追わず、形を読まない
    const typeLike = (t) => t?.t === 'id' && (TYPE_WORDS.has(t.v) || this.ctx.typedefs.has(t.v) || t.v === 'bool');
    this.shadowed = this.toks.some((t, k) => t.t === 'id' && (this.ctx.typedefs.has(t.v) || t.v === 'bool')
      && (typeLike(this.toks[k - 1]) && this.toks[k - 1].v !== 'typedef' || this.toks[k - 1]?.v === '*' && typeLike(this.toks[k - 2]))
      && this.toks[k + 1]?.t === 'op' && ['=', ';', ',', ')', '['].includes(this.toks[k + 1].v)
      && !this.toks.slice(Math.max(0, k - 12), k).some(x => x.v === 'typedef'));
    // ヘッダーが定める size_t・int32_t など（ADR-041）
    for (const m of source.matchAll(/^[ \t]*#[ \t]*include[ \t]*<([^>]+)>/gm)) this.ctx.includeTypedefs(m[1]);
    // <pthread.h> のまだ扱わない型（pthread_attr_t など）も型の名前として読む。「まだ」と言うのは評価器（ADR-048 段階 3）
    if (this.ctx.lang === 'c' && /^[ \t]*#[ \t]*include[ \t]*<pthread\.h>/m.test(source)) for (const m of source.matchAll(/\bpthread_\w+_t\b/g)) if (!this.ctx.typedefs.has(m[0])) this.ctx.typedefs.set(m[0], T.int);
    // <stdarg.h> の va_list（ADR-031。lezer は va_arg(ap, int) の型を誤りと読むので、ここで文の形を読み直す）
    if (STDARG_INCLUDE.test(source)) { this.ctx.typedefs.set('va_list', T.int); this.ctx.includes.add('stdarg.h'); }
  }

  peek(k = 0) { return this.toks[this.i + k]; }
  next() { return this.toks[this.i++]; }
  is(v, k = 0) { const t = this.peek(k); return !!t && t.v === v && (t.t === 'op' || t.t === 'id'); }
  isOp(v, k = 0) { const t = this.peek(k); return !!t && t.t === 'op' && t.v === v; }

  /** 誤り：gcc の「expected X before 次の字句」。X が ; ) ] なら前の字句の直後の位置 */
  fail(ja, en, { afterPrev = false } = {}) {
    const tk = this.peek();
    const where = tk ? `before ${quoteTok(tk)}` : 'at end of input';
    const pos = afterPrev && this.i > 0 ? this.toks[this.i - 1].to - 1 : tk ? tk.from : Math.max(0, this.src.length - 1);
    throw this.ctx.syntaxError(ja, pos, `${en} ${where}`);
  }

  expect(v, ja) {
    if (this.isOp(v)) return this.next();
    this.fail(ja ?? `「${v}」が必要です`, `expected '${v}'`, { afterPrev: AFTER_PREV.has(v) });
  }

  /** 式を読む（minPrec：1 はコンマ演算子まで、2 は代入まで、3 は条件演算子まで） */
  expr(minPrec = 1) {
    if (!this.peek()) this.fail('式が必要です', 'expected expression');
    const p = new ExprParser(this.ctx, this.toks, this.src.length, null);
    p.i = this.i;
    p.parseExpr(minPrec);
    this.i = p.i;
  }

  /** 対応するかっこまで飛ばす（中身は読まない） */
  skipBalanced() {
    const open = this.next().v;
    const close = { '(': ')', '[': ']', '{': '}' }[open];
    let depth = 1;
    while (this.peek()) {
      const t = this.next();
      if (t.t !== 'op') continue;
      if (t.v === open) depth++;
      else if (t.v === close && --depth === 0) return;
    }
    throw new Bail();
  }

  // ── 関数の外 ──

  program() {
    if (this.shadowed) throw new Bail();
    while (this.peek()) {
      const tk = this.peek();
      if (tk.t === 'id' && STMT_WORDS.has(tk.v) || tk.t === 'op' && tk.v === '}') {
        this.fail(`「${tk.v}」が関数の外にあります（その前の「}」が多すぎるか、「{」が足りません）`, `expected identifier or '('`);
      }
      // 宣言・関数の定義：; か、関数の本体の { まで
      let depth = 0;
      for (;;) {
        const t = this.peek();
        if (!t) throw new Bail();
        if (t.t === 'op' && depth === 0 && t.v === ';') { this.next(); break; }
        if (t.t === 'op' && t.v === '{' && depth === 0 && this.toks[this.i - 1]?.v === ')') { this.block(false); break; }
        if (t.t === 'op' && '([{'.includes(t.v)) depth++;
        if (t.t === 'op' && ')]}'.includes(t.v)) depth--;
        this.next();
      }
    }
  }

  // ── 関数の中 ──

  /** { 文… }。ifBody：if の本体のブロック（中の else は「} の忘れ」） */
  block(ifBody) {
    this.expect('{');
    for (;;) {
      const tk = this.peek();
      if (!tk) {
        throw this.ctx.syntaxError('「}」が足りません', Math.max(0, this.src.length - 1), 'expected declaration or statement at end of input');
      }
      if (tk.t === 'op' && tk.v === '}') { this.next(); return; }
      if (tk.t === 'id' && tk.v === 'else') {
        if (ifBody) this.fail('else の前に、if の { } を閉じる「}」が必要です', "expected '}'");
        throw this.ctx.syntaxError('else に対応する if がありません', tk.from, "'else' without a previous 'if'");
      }
      this.blockItem();
    }
  }

  blockItem() {
    const tk = this.peek();
    if (tk.t === 'id' && tk.v === 'case') {
      this.next();
      this.expr(3);
      if (!this.isOp(':')) this.fail('case の値のあとに「:」が必要です', "expected ':' or '...'");
      this.next();
      return;
    }
    if (tk.t === 'id' && tk.v === 'default') {
      this.next();
      // gcc は、default の「:」の忘れは前の字句の直後で、case の「:」の忘れは次の字句の位置で知らせる
      if (!this.isOp(':')) this.fail('default のあとに「:」が必要です', "expected ':'", { afterPrev: true });
      this.next();
      return;
    }
    // ラベル（name:）：ブロックの中では、続くものを次の項目として読む（宣言・} も来てよい。gcc は -pedantic でなければ通す。ADR-049）
    if (tk.t === 'id' && this.isOp(':', 1) && !STMT_WORDS.has(tk.v) && !this.declStart()) { this.next(); this.next(); return; }
    if (this.declStart()) { this.declaration(); return; }
    this.statement(false);
  }

  declStart() {
    const tk = this.peek();
    return tk?.t === 'id' && (TYPE_WORDS.has(tk.v) || STORAGE.has(tk.v) || this.ctx.typedefs.has(tk.v) || tk.v === 'bool');
  }

  /** 条件のかっこ：( 式 ) */
  condition(kw) {
    if (!this.isOp('(')) this.fail(`${kw} のあとには「(」が必要です（${kw} (条件) の形にします）`, "expected '('");
    this.next();
    this.expr();
    this.expect(')', `「)」が必要です（${kw} の条件のかっこが閉じていません）`);
  }

  statement(ifBody) {
    const tk = this.peek();
    if (!tk) throw this.ctx.syntaxError('「}」が足りません', Math.max(0, this.src.length - 1), 'expected declaration or statement at end of input');
    if (tk.t === 'op' && tk.v === '{') return this.block(ifBody);
    if (tk.t === 'op' && tk.v === ';') { this.next(); return; }
    if (tk.t === 'id') {
      // ラベル（name: 文）と goto name;
      if (this.isOp(':', 1) && !STMT_WORDS.has(tk.v) && !this.declStart()) { this.next(); this.next(); return this.statement(false); }
      if (tk.v === 'goto') {
        this.next();
        if (this.isOp('*')) throw this.ctx.unsupported('計算した飛ぶ先への goto（goto *p;）', tk.from, 'computed goto (goto *p)');   // GNU の拡張（ADR-049 ★4 案 a）
        if (this.peek()?.t !== 'id') throw new Bail();
        this.next();
        this.expect(';', '文の終わりに「;」がありません');
        return;
      }
      switch (tk.v) {
        case 'if':
          this.next();
          this.condition('if');
          this.statement(true);
          if (this.is('else')) { this.next(); this.statement(false); }
          return;
        case 'while':
          this.next();
          this.condition('while');
          this.statement(false);
          return;
        case 'do':
          this.next();
          this.statement(false);
          if (!this.is('while')) this.fail('do { … } のあとには while (条件); が必要です', "expected 'while'");
          this.next();
          this.condition('while');
          this.expect(';', 'do … while (条件) の終わりに「;」が必要です');
          return;
        case 'for': {
          this.next();
          if (!this.isOp('(')) this.fail('for のあとには「(」が必要です', "expected '('");
          this.next();
          const sep = 'for の ( ) の中は「初期化; 条件; 更新」のように、2 つの「;」で区切ります';
          if (this.declStart()) this.declaration(sep);
          else { if (!this.isOp(';')) this.expr(); this.expect(';', sep); }
          if (!this.isOp(';')) this.expr();
          this.expect(';', sep);
          if (!this.isOp(')')) this.expr();
          this.expect(')', '「)」が必要です（for のかっこが閉じていません）');
          this.statement(false);
          return;
        }
        case 'switch':
          this.next();
          this.condition('switch');
          this.statement(false);
          return;
        case 'break': case 'continue':
          this.next();
          this.expect(';', `${tk.v} のあとに「;」が必要です`);
          return;
        case 'return':
          this.next();
          if (!this.isOp(';')) this.expr();
          this.expect(';', '文の終わりに「;」がありません');
          return;
        case 'case': case 'default':
          // if (x) case 1: のような形。gcc はラベルとして読む
          throw new Bail();
        case 'else':
          this.fail('if (条件) のあとに、条件が成り立つときに実行する文がありません（else の前）', 'expected expression');
      }
      if (this.declStart()) {
        // 宣言は文の位置に書けない（if (x) int y = 1;）。gcc は expected expression before 'int'
        this.fail(`ここには宣言（${tk.v} …）は書けません（{ } で囲みます）`, 'expected expression');
      }
    }
    this.expr();
    this.expect(';', '文の終わりに「;」がありません');
  }

  /** 宣言：型の語… 変数 [= 初期化子], … ;（semiJa：「;」がないときの説明） */
  declaration(semiJa) {
    let sawBase = false;
    while (this.peek()?.t === 'id' && (TYPE_WORDS.has(this.peek().v) || STORAGE.has(this.peek().v) || this.peek().v === 'bool' || !sawBase && this.ctx.typedefs.has(this.peek().v))) {
      const w = this.next().v;
      if (w === 'struct' || w === 'union' || w === 'enum') {
        if (this.peek()?.t === 'id') this.next();
        if (this.isOp('{')) this.skipBalanced();
        sawBase = true;
      } else if (this.ctx.typedefs.has(w)) sawBase = true;
      else if (!STORAGE.has(w) && w !== 'const' && w !== 'volatile') sawBase = true;
    }
    if (this.isOp(';')) { this.next(); return; }
    for (;;) {
      while (this.isOp('*') || this.is('const')) this.next();
      if (this.peek()?.t !== 'id') throw new Bail();   // 関数へのポインタ（(*f)(…)）など
      this.next();
      let params = false;
      while (this.isOp('[') || this.isOp('(')) { params = this.isOp('('); this.skipBalanced(); }
      if (params && this.isOp('{')) throw new Bail();   // 関数の中の関数の定義（gcc だけの書き方。gcc は通す。ADR-054）：ここでは誤りとしない
      let afterInit = false;
      if (this.isOp('=')) {
        this.next();
        if (this.isOp('{')) this.skipBalanced(); else this.expr(2);
        afterInit = true;
      }
      if (this.isOp(',')) { this.next(); continue; }
      if (this.isOp(';')) { this.next(); return; }
      if (semiJa) this.fail(semiJa, "expected ';'", { afterPrev: true });
      this.fail(this.peek() ? `「${this.peek().v}」の前に「;」が必要です（その前の宣言の終わり）` : '宣言の終わりに「;」が必要です', afterInit ? "expected ',' or ';'" : "expected '=', ',', ';', 'asm' or '__attribute__'");
    }
  }
}

/**
 * 文の形の最初の誤り（gcc と同じ文面の CSyntaxError）。見つからない・分からない形なら null
 * @param {string} source
 * @param {object} pm 位置 → 行・桁（parse.js の positionMapper）
 */
export function structureError(source, pm) {
  let r;
  try {
    r = new StructureReader(source, pm);
    r.program();
  } catch (e) {
    if (e instanceof LexError) return null;   // 字句の誤りは parse.js が先に知らせる
    if (e instanceof CSyntaxError) return e;
    if (e instanceof Bail) return null;
    throw e;
  }
  return null;
}
