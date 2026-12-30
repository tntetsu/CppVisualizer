/**
 * notices.js — 注意（gcc が -Wall で警告するが、意味は決まっているので止めない書き方。ADR-007）
 *
 * 静的な検査（check.js）の済んだ木をたどり、gcc の警告と同じ行・同じ英語の文面の注意を集める。
 * 日本語は、何が起きるかと直し方の説明。実行は止めず、画面ではコンソールの最初の行（warn）として見せる（c-debugger.js）。
 * どの注意も、gcc の警告と行・文面が同じことを tests/notices.test.js が比べる（tests/notices/・サンプル・比較のケース）。
 *
 * 扱う警告：-Wparentheses（条件の中の =・a < b < c・比べた結果の ==・&& と || の混在）・-Wdangling-else・
 * -Wmisleading-indentation・-Wunused-variable・-Wunused-but-set-variable・-Wunused-value・-Wsizeof-array-argument・
 * -Wreturn-local-addr・-Wreturn-type・-Wformat-extra-args・-Waddress・-Wchar-subscripts・-Wunused-result（受け取らない std::async。ADR-048）・
 * -Wunused-label（ADR-049）
 */
import { T, isArray, isFunc, gccTypeName, typeName } from './types.js';
import { FORMAT_FUNCS, formatSpecs } from './format-spec.js';

/** gcc に合わせて、注意を作る。flag は gcc の警告の名前（テストで比べる対象を決める） */
const notice = (node, flag, en, ja) => ({ line: node.loc?.line ?? node.line, flag, en, ja });

/** 子のノード（AST の性質のうち、ノードかノードの配列のもの）。型・位置・結び付けはたどらない */
const SKIP = new Set(['loc', 'end', 'range', 'ctype', 'binding', 'targetType', 'argType', 'allocType', 'opType', 'cmpType', 'scanfTypes', 'staticScope', 'params', 'id', 'staticTypes']);
function children(node) {
  const out = [];
  for (const [k, v] of Object.entries(node)) {
    if (SKIP.has(k) || !v || typeof v !== 'object') continue;
    if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') out.push(x); }
    else if (typeof v.type === 'string') out.push(v);
  }
  return out;
}

const COMPARE = new Set(['<', '>', '<=', '>=', '==', '!=']);
const RELATIONAL = new Set(['<', '>', '<=', '>=']);
const isAssign = (e) => e?.type === 'AssignmentExpression' && e.operator === '=' && !e.paren;

/** 式に副作用（代入・++/--・呼び出し）があるか */
function hasSideEffect(e) {
  if (!e || typeof e !== 'object') return false;
  if (['AssignmentExpression', 'UpdateExpression', 'CallExpression', 'NewExpression', 'DeleteExpression'].includes(e.type)) return true;
  if (e.type === 'BinaryExpression' && e.stream) return true;   // C++ の cout << x・cin >> x（入出力。ADR-009）
  return children(e).some(hasSideEffect);
}

/** 後始末の要る中身（string・vector・map・デストラクタを書いたクラス）を持つ型か（構造化束縛の使わない名前の注意。ADR-035） */
function nonTrivial(t, seen = new Set()) {
  if (!t || seen.has(t)) return false;
  seen.add(t);
  if (['string', 'vector', 'map'].includes(t.kind) || t.cls?.ovs?.has(`~${t.tag}`)) return true;   // デストラクタを書いたクラス
  if (t.kind === 'array') return nonTrivial(t.of, seen);
  return t.kind === 'struct' && (t.fields ?? []).some(f => nonTrivial(f.type, seen));
}

class NoticeCollector {
  constructor(ast) {
    this.ast = ast;
    this.out = [];
    this.uses = new Map();   // 宣言の情報 → { reads, sets }
    // 行の頭からの位置（else の行を探す）
    this.lineStarts = [0];
    for (let i = 0; i < ast.source.length; i++) if (ast.source[i] === '\n') this.lineStarts.push(i + 1);
  }

  add(n) { this.out.push(n); }

  lineOf(offset) {
    let lo = 0, hi = this.lineStarts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.lineStarts[mid] <= offset) lo = mid; else hi = mid - 1; }
    return lo + 1;
  }

  use(info) {
    let u = this.uses.get(info);
    if (!u) this.uses.set(info, u = { reads: 0, sets: 0 });
    return u;
  }

  run() {
    for (const item of this.ast.body) {
      if (item.type !== 'FunctionDeclaration') continue;
      this.uses = new Map();
      this.bindGroups = [];
      this.labelNodes = [];
      this.fnName = item.id.name;
      this.walk(item.body);
      this.unused(item.body);
      // 使わないラベル（-Wunused-label。ADR-049 ★4 案 a）：どの goto も飛ばないラベル（check.js が used を付ける）
      for (const l of this.labelNodes) {
        if (!l.used) this.add(notice(l, 'unused-label', `label '${l.label.name}' defined but not used`, `ラベル ${l.label.name} へ飛ぶ goto がありません（使わないなら消します）`));
      }
      if (item.id.name !== 'main' && !isVoidRet(item) && this.completes(item.body)) {
        this.add(notice({ line: item.bodyEnd.line }, 'return-type', 'control reaches end of non-void function',
          `関数 ${item.id.name} は、終わりの } まで来ると値を返さずに終わります（どの道を通っても return で値を返すようにします）`));
      }
    }
    this.out.sort((a, b) => a.line - b.line);
    return this.out;
  }

  // ── たどる ──

  walk(node, ctx = {}) {
    if (!node || typeof node !== 'object') return;
    switch (node.type) {
      case 'LambdaExpression':
        // キャプチャした外の変数は使ったと数える（gcc と同じ）。本体の中の名前はキャプチャの記録に結び付いている（Phase 6b）
        for (const c of node.captured ?? []) {
          if (c.info) this.use(c.info).reads++;
          else if (c.init) this.walk(c.init, ctx);   // [m = k + 1]：初期化の式の中の名前
        }
        this.walk(node.body, ctx);
        return;
      case 'Identifier':
        // 条件の中の配列の名前（いつも真）だけでは、gcc は「使った」と数えない（「入れたが使っていない」）
        if (node.binding) this.use(node.binding)[node.addressOnly ? 'sets' : 'reads']++;
        return;
      case 'VariableDeclaration':
        // 宣言した変数を数え始める（一度も名前が出てこなければ「使われていません」）
        for (const d of node.declarations) if (d.binding) this.use(d.binding);
        for (const d of node.declarations) if (d.bindNames) this.bindGroups.push(d);   // auto [a, b] = p;（ADR-035）
        break;
      case 'AssignmentExpression':
        if (node.operator === '=') { this.store(node.left); this.walk(node.right); return; }
        break;
      case 'IfStatement': case 'WhileStatement': case 'DoWhileStatement': case 'ForStatement':
        if (node.test) this.condition(node.test, node);
        if (node.type === 'IfStatement' && !node.alternate && node.consequent?.type === 'IfStatement' && node.consequent.alternate) {
          this.add(notice(node, 'dangling-else', "suggest explicit braces to avoid ambiguous 'else'",
            'else は近いほう（内側）の if につきます。字下げと意味が合っているか確かめ、{ } を付けて書きます'));
        }
        break;
      case 'BlockStatement':
        this.indentation(node.body);
        break;
      case 'LabeledStatement':
        this.labelNodes?.push(node);
        break;
      case 'SwitchStatement':
        for (const c of node.cases ?? []) this.indentation(c.consequent ?? []);
        break;
      case 'ExpressionStatement':
        this.noEffect(node);
        break;
      case 'BinaryExpression':
        this.comparison(node);
        break;
      case 'LogicalExpression':
        this.logical(node);
        break;
      case 'UnaryExpression':
        if (node.operator === '!') this.truth(node.argument);
        break;
      case 'ConditionalExpression':
        this.truth(node.test);
        break;
      case 'SizeofExpression':
        this.sizeofParam(node);
        break;
      case 'ReturnStatement':
        this.returnLocal(node);
        break;
      case 'MemberExpression':
        // 配列・ポインタの添字だけ（C++ の map・vector・string の [] は関数の呼び出しで、g++ も警告しない）
        if (node.computed && node.property.ctype === T.char && !node.mapIndex && !node.vecIndex && !node.stringIndex) {
          this.add(notice(node.property, 'char-subscripts', "array subscript has type 'char'",
            'char の添字は、負の数になることがあります（unsigned char か int にします）'));
        }
        break;
      case 'CallExpression':
        this.extraArgs(node);
        break;
    }
    for (const c of children(node)) this.walk(c, ctx);
  }

  /** 代入の左辺：名前そのもの・配列の要素・構造体のフィールドに入れるのは「入れた」。添字の式は「使った」 */
  store(lhs) {
    if (lhs.type === 'Identifier') { if (lhs.binding) this.use(lhs.binding).sets++; return; }
    if (lhs.type === 'MemberExpression' && !lhs.arrow && !lhs.swapped && (isArray(lhs.object.ctype) || !lhs.computed)) {
      this.store(lhs.object);
      if (lhs.computed) this.walk(lhs.property);
      return;
    }
    this.walk(lhs);
  }

  // ── 使わない変数 ──

  unused() {
    // 構造化束縛の宣言：どの名前も読まなければ、宣言の全体に 1 つ（g++ と同じ。名前ごとには言わない。ADR-035）
    // g++ の決まり：名前に代入しても「使った」。写した値に後始末の要る中身（string・vector・クラス）があれば言わない。
    // 参照（auto &）と配列は unused、構造体・pair の写しは set but not used と書く
    for (const d of this.bindGroups ?? []) {
      if (d.bindings.some(b => this.uses.get(b)?.reads > 0 || this.uses.get(b)?.sets > 0)) continue;
      if (!d.bindRef && nonTrivial(d.elemType)) continue;
      const ja = `構造化束縛 ${d.id.name} の名前を、どれもどこでも使っていません`;
      if (d.bindRef || d.elemType?.kind === 'array') this.add(notice({ line: d.id.loc.line }, 'unused-variable', 'unused structured binding declaration', ja));
      else this.add(notice({ line: d.id.loc.line }, 'unused-but-set-variable', 'structured binding declaration set but not used', ja));
    }
    for (const [info, u] of this.uses) {
      if (!info.local || info.param || u.reads > 0 || info.bindPart) continue;
      // 参照（int &e = a[1];）への代入は、結び付けた先を書き換えるので「使った」（g++ も警告しない。ADR-009）
      if (info.type?.kind === 'ref' && u.sets > 0) continue;
      let et = info.type;
      while (isArray(et)) et = et.of;
      if (info.constUsed) continue;   // int a[N]; の大きさなどに使った定数（ADR-053）
      if (et?.kind === 'smart') continue;   // スマートポインタ（スコープの終わりに指す先を解放する。g++ も警告しない。ADR-046）
      if (et?.cls) continue;   // クラスのオブジェクトとその配列（コンストラクタ・デストラクタが働く。g++ も警告しない。ADR-009 の追記 5b・ADR-021）
      if (nonTrivial(et)) continue;   // string・vector・map（後始末の要る中身。g++ も警告しない。ADR-047 で見つけた）
      // thread・mutex・lock_guard・unique_lock は警告しない。atomic・chrono の時間は、初期化の値を書いたら警告しない（g++ と同じ。ADR-048）
      if (['thread', 'mutex', 'lock', 'condvar', 'future', 'promise'].includes(et?.kind) || (['atomic', 'duration'].includes(et?.kind) && info.syncInit)) continue;
      const name = info.name;
      const at = { line: info.loc.line };
      if (u.sets > 0) {
        this.add(notice(at, 'unused-but-set-variable', `variable '${name}' set but not used`,
          `変数 ${name} に値を入れていますが、その値をどこでも使っていません`));
      } else {
        this.add(notice(at, 'unused-variable', `unused variable '${name}'`, `変数 ${name} は使われていません`));
      }
    }
  }

  // ── 条件 ──

  /** if・while・do・for の条件 */
  condition(test, stmt) {
    if (isAssign(test)) {
      const kw = { IfStatement: 'if', WhileStatement: 'while', DoWhileStatement: 'while', ForStatement: 'for' }[stmt.type];
      this.add(notice(test, 'parentheses', 'suggest parentheses around assignment used as truth value',
        `${kw} の条件で = を使っています。比べるなら == です（代入した値で調べるつもりなら、((${'x = …'})) のようにかっこを 2 重にします）`));
    }
    this.truth(test);
  }

  /** 真偽として使う式：配列・関数の名前はいつも真 */
  truth(e) {
    if (e?.type !== 'Identifier' || e.paren) return;
    const t = e.binding?.type ?? (e.funcName ? 'func' : null);
    if (t === 'func' || isArray(t) || isFunc(t)) {
      e.addressOnly = true;
      this.add(notice(e, 'address', `the address of '${e.name}' will always evaluate as 'true'`,
        `${t === 'func' || isFunc(t) ? '関数' : '配列'} ${e.name} の名前は 0 にならないので、この条件はいつも成り立ちます`));
    }
  }

  comparison(e) {
    const op = e.operator;
    if (RELATIONAL.has(op) && e.left?.type === 'BinaryExpression' && RELATIONAL.has(e.left.operator) && !e.left.paren) {
      this.add(notice(e, 'parentheses', "comparisons like 'X<=Y<=Z' do not have their mathematical meaning",
        `${e.left.operator} と ${op} が続いています。a < b < c は「a < b の結果（0 か 1）と c を比べる」になります。両方を調べるなら a < b && b < c と書きます`));
      return;
    }
    if ((op === '==' || op === '!=') && [e.left, e.right].some(x => x?.type === 'BinaryExpression' && COMPARE.has(x.operator) && !x.paren)) {
      this.add(notice(e, 'parentheses', `suggest parentheses around comparison in operand of '${op}'`,
        `比べた結果（0 か 1）を、さらに ${op} で比べています。意図どおりか確かめ、かっこで囲みます`));
    }
  }

  logical(e) {
    if (e.operator === '||' && [e.left, e.right].some(x => x?.type === 'LogicalExpression' && x.operator === '&&' && !x.paren)) {
      this.add(notice(e, 'parentheses', "suggest parentheses around '&&' within '||'",
        '&& と || が混ざっています。&& が先に計算されます（意図どおりか確かめ、かっこを付けて書きます）'));
    }
    this.truth(e.left);
    this.truth(e.right);
  }

  // ── 文 ──

  noEffect(s) {
    const e = s.expression;
    if (e.type === 'CastExpression' && e.targetType === T.void) return;
    if (e.nodiscardText) {   // async(f);（ADR-048 段階 2）：結果の future がその文の終わりで待つので、別のスレッドで動かしたことにならない
      this.add(notice(e, 'unused-result', e.nodiscardText, 'std::async の結果（future）を受け取っていません。受け取らないと、この文の終わりで終わりを待つので、ほかの処理と並んで動きません（auto f = async(…); と受け取ります）'));
      return;
    }
    if (!hasSideEffect(e)) {
      const hint = e.type === 'BinaryExpression' && e.operator === '==' ? '代入のつもりなら = です' : '計算した結果を、どこにも入れていません';
      this.add(notice(e.type === 'BinaryExpression' ? { line: this.lineOf(e.range[0]) } : e, 'unused-value', 'statement with no effect',
        `この文は何もしません（${hint}）`));
      return;
    }
    if (e.type === 'BinaryExpression' && e.stream) return;   // cout << x; の値（ストリーム）は使わなくてよい
    if (e.type === 'UnaryExpression' && e.operator === '*' || e.type === 'BinaryExpression' || e.type === 'MemberExpression') {
      const hint = e.type === 'UnaryExpression' ? '（ポインタを進めるだけなら * は要りません）' : '';
      this.add(notice(e, 'unused-value', 'value computed is not used', `計算した値が使われていません${hint}`));
    }
  }

  /** 字下げと合わない本体：if・else・while・for の本体が { } でなく、次の文が本体のように字下げされている */
  indentation(list) {
    for (let i = 0; i < list.length - 1; i++) {
      const g = list[i], n = list[i + 1];
      const check = (kw, guardLoc, body) => {
        if (!body || body.type === 'BlockStatement') return;
        const B = body.loc, N = n.loc, G = guardLoc;
        const warn = B.line === N.line
          || (B.line > G.line && N.line > B.line && N.column === B.column)
          || (B.line === G.line && N.line > B.line && N.column > G.column);
        if (!warn) return;
        const empty = body.type === 'EmptyStatement';
        const where = B.line === N.line ? '同じ行に続けて書いた次の文' : '字下げされた次の文';
        this.add(notice({ line: G.line }, 'misleading-indentation', `this '${kw}' clause does not guard...`,
          empty ? `${kw} (…) のすぐあとの「;」が本体です。次の文は、条件に関係なく実行されます`
            : `${kw} の本体は次の 1 文だけです。${where}は、${kw === 'else' ? 'if の条件' : '条件'}に関係なく実行されます（2 文以上を本体にするなら { } で囲みます）`));
      };
      if (g.type === 'IfStatement') {
        if (!g.alternate) check('if', g.loc, g.consequent);
        else if (g.alternate.type !== 'IfStatement') {
          const src = this.ast.source;
          const elseAt = src.lastIndexOf('else', g.alternate.range[0]);
          check('else', { line: this.lineOf(elseAt), column: elseAt - this.lineStarts[this.lineOf(elseAt) - 1] + 1 }, g.alternate);
        }
      }
      if (g.type === 'WhileStatement') check('while', g.loc, g.body);
      if (g.type === 'ForStatement') check('for', g.loc, g.body);
    }
  }

  sizeofParam(e) {
    const a = e.argument;
    if (a?.type !== 'Identifier' || !a.binding?.arrayParam) return;
    this.add(notice(e, 'sizeof-array-argument', `'sizeof' on array function parameter '${a.name}' will return size of '${gccTypeName(a.binding.type)}'`,
      `引数の配列 ${a.name} は、実際にはポインタ（${typeName(a.binding.type)}）です。sizeof はポインタの大きさ（${a.binding.type.size}）になります（要素の数は、別の引数で渡します）`));
  }

  returnLocal(s) {
    const e = s.argument;
    if (!e) return;
    const local = (id) => id?.type === 'Identifier' && id.binding?.local && !id.binding.isStatic && !id.binding.param;
    const hit = e.type === 'UnaryExpression' && e.operator === '&' && local(e.argument) ? e.argument
      : local(e) && isArray(e.binding.type) ? e : null;
    if (!hit) return;
    this.add(notice(s, 'return-local-addr', 'function returns address of local variable',
      `関数が終わるとなくなる変数 ${hit.name} のアドレスを返しています（呼んだ側で使うと、なくなった変数を使うことになります）`));
  }

  extraArgs(e) {
    const ff = FORMAT_FUNCS[e.callee?.builtin];
    const fmt = ff && e.arguments[ff.fmt];
    if (!fmt?.isString) return;
    const specs = formatSpecs(fmt.value, ff.kind);
    if (specs.length >= e.arguments.length - ff.fmt - 1) return;
    this.add(notice(fmt, 'format-extra-args', 'too many arguments for format',
      `${e.callee.builtin} の書式の % の指定より、渡した値が多いです（余った値は使われません）`));
  }

  // ── 値を返さずに終わる関数（-Wreturn-type） ──

  /** 文の終わりまで来られるか（return・exit・止まらないループで終わらないか） */
  completes(s) {
    if (!s) return true;
    switch (s.type) {
      case 'BlockStatement': {
        // goto（ADR-049）：goto の後ろへは来ないが、ラベルの所からは、また来られる
        let reach = true;
        for (const x of s.body) {
          if (x.type === 'LabeledStatement') reach = true;
          else if (reach) reach = this.completes(x);
        }
        return reach;
      }
      case 'ReturnStatement': case 'GotoStatement': return false;
      case 'ExpressionStatement': {
        const c = s.expression;
        return !(c.type === 'CallExpression' && ['exit', 'abort'].includes(c.callee?.name));
      }
      case 'IfStatement': return !s.alternate || this.completes(s.consequent) || this.completes(s.alternate);
      case 'WhileStatement': case 'ForStatement': case 'DoWhileStatement': {
        const forever = !s.test || (s.test.type === 'Literal' && Number(s.test.value) !== 0);
        return !forever || hasBreak(s.body, true);
      }
      case 'SwitchStatement': {
        if (!s.cases.some(c => c.default)) return true;
        if (s.cases.some(c => c.consequent.some(x => hasBreak(x, true)))) return true;
        const last = s.cases.at(-1);
        return last.consequent.every(x => this.completes(x));
      }
      default: return true;
    }
  }
}

/** この繰り返し・switch から抜ける break があるか（内側の繰り返し・switch の break は数えない） */
function hasBreak(s, top) {
  if (!s || typeof s !== 'object') return false;
  if (s.type === 'BreakStatement') return true;
  if (!top && ['WhileStatement', 'ForStatement', 'DoWhileStatement', 'SwitchStatement'].includes(s.type)) return false;
  return children(s).some(c => hasBreak(c, false) || (c.type === 'SwitchCase' && c.consequent?.some(x => hasBreak(x, false))));
}

const isVoidRet = (fn) => fn.returnType?.kind === 'void';

/** 静的な検査の済んだ AST の注意（行の順） */
export function collectNotices(ast) {
  return new NoticeCollector(ast).run();
}

/** 注意の表示の文（コンソールの行） */
export function noticeText(n, lang) {
  return lang === 'en' ? `warning (line ${n.line}): ${n.en}` : `⚠ 注意（${n.line}行目）: ${n.ja}`;
}
