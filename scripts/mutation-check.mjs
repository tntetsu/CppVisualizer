/**
 * mutation-check.mjs — わざと壊す確認（mutation）：テストが誤りを見つけられるかを、わざと壊して確かめる（docs/harness-plan.md 2-2、HAR-001・HAR-010・HAR-036）
 *
 * ミューテーションテストの考え方だが、壊し方は機械的に作らず、見張り続けたい誤りを人が選んで下の表に書く（docs/harness/README.md）
 *
 *   node scripts/mutation-check.mjs                   # ふだん：前に通ってから「壊すファイル・テストのファイル・壊し方」が変わった通りだけ
 *   node scripts/mutation-check.mjs --all             # 全部の通り（高々 1 日 1 回、人の手で。CI には載せない。台帳 XR-034）
 *   node scripts/mutation-check.mjs [名前の一部...]   # 名前にそれを含むものだけ
 *   node scripts/mutation-check.mjs --defer-alone     # 単独で流すテスト（lib/alone-tests.mjs）を使う通りを後回しにする（--alone はその通りだけ。npm run test:alone が使う。HAR-043）
 *   node scripts/mutation-check.mjs --status [ファイル...]   # 印の確かめ（commit-gate.py が使う）：ファイルに関わる通りのうち、まだ流していないもの
 *
 * 一時的な作業ツリー（HEAD に、今の作業中の変更を重ねたもの）で、ソースやハーネスを 1 か所ずつわざと壊し、
 * 対応するテストが**失敗する**ことを確かめる。失敗しなかった（見逃した）ものがあれば終了コード 1。
 * 壊し方を足すときは、下の MUTATIONS に足す（見逃したら、テストを直す）。
 * 本物の処理系の結果（tests/.cache/）は一時的な作業ツリーにも写すので、gcc・gdb は流し直さない。
 * 作業ツリーを CPPV_MUTATION_JOBS（既定は 4 と CPU の数の小さいほう）だけ作り、並べて流す（HAR-034、台帳 XR-022）。
 *
 * 印（.harness/mutation.json）は通りごとに「壊し方＋壊すファイル＋テストのファイル」のハッシュを持つ（HAR-036）。
 * テストが読むほかのファイル（tests/cases/ など）は見ない（利用者の決定。台帳 XR-034）。全部を流して見逃しがなかった日時は fullAt
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { stampDir } from './harness-stamp.mjs';
import { basename, dirname, join, resolve } from 'node:path';
import { overlayFiles } from './lib/worktree-overlay.mjs';
import { ALONE_TESTS } from './lib/alone-tests.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);

/** { name, file, from, to, test }：file の from（1 か所だけあること）を to に変えると、test が失敗するはず */
const MUTATIONS = [
  // 演算子の優先順位と結合の向き（HAR-001。Phase 0 の追記で手で流した 12 通り）
  ...[
    ['シフトと + を同じ強さに', "'<<': 11, '>>': 11,", "'<<': 12, '>>': 12,"],
    ['比較をシフトより強く', "'<': 10, '>': 10, '<=': 10, '>=': 10,", "'<': 11, '>': 11, '<=': 11, '>=': 11,"],
    ['& と ^ を入れ替え', "'^': 7, '&': 8,", "'^': 8, '&': 7,"],
    ['| と ^ を入れ替え', "'|': 6, '^': 7,", "'|': 7, '^': 6,"],
    ['== を < と同じ強さに', "'==': 9, '!=': 9, '<': 10", "'==': 10, '!=': 10, '<': 10"],
    ['&& と || を同じ強さに', "'||': 4, '&&': 5,", "'||': 5, '&&': 5,"],
    ['* を + と同じ強さに', "'*': 13, '/': 13, '%': 13,", "'*': 12, '/': 13, '%': 13,"],
    ['二項演算子を右結合に', 'const right = this.parseExpr(p + 1);', 'const right = this.parseExpr(p);'],
    ['条件演算子を左結合に', 'const alternate = this.parseExpr(3);', 'const alternate = this.parseExpr(4);'],
  ].map(([name, from, to]) => ({ name: `優先順位：${name}`, file: 'src/engine/parse.js', from, to, test: 'tests/precedence.test.js' })),
  { name: '優先順位：前置の演算子の中を * まで読む', file: 'src/engine/parse.js',
    from: "if (['-', '+', '!', '~', '*', '&'].includes(tk.v)) {\n        this.next();\n        const argument = this.parseUnary();",
    to: "if (['-', '+', '!', '~', '*', '&'].includes(tk.v)) {\n        this.next();\n        const argument = this.parseExpr(13);", test: 'tests/precedence.test.js' },
  { name: '優先順位：sizeof の中を + まで読む', file: 'src/engine/parse.js',
    from: "      const argument = this.parseUnary();\n      return this.node('SizeofExpression'", to: "      const argument = this.parseExpr(12);\n      return this.node('SizeofExpression'", test: 'tests/precedence.test.js' },

  // 未定義動作の検出（ADR-004）
  { name: '未定義動作：解放後の使用を見逃す', file: 'src/engine/memory.js', from: '  if (m.freed) {', to: '  if (false) {', test: 'tests/ub.test.js' },
  { name: '未定義動作：int のあふれを見逃す', file: 'src/engine/interpreter.js',
    from: "  if (r > 2147483647 || r < -2147483648) throw overflowError(x, op, y, t, loc);", to: '', test: 'tests/ub.test.js' },
  { name: '未定義動作：順序の決まっていない書き換えを見逃す', file: 'src/engine/check.js',
    from: '        if (parts.w.has(target.name)) throw conflict(target.name, e);', to: '', test: 'tests/sequence.test.js' },

  // gcc より厳しくする静的な検査（ADR-004 の追記、Phase 2）
  { name: '静的な検査：printf の整数の順位（int・long）の違いを見逃す', file: 'src/engine/format-spec.js',
    from: '      return { ok: (t) => isInteger(t) && promote(t).rank === rank, name };', to: '      return { ok: (t) => isInteger(t), name };', test: 'tests/check.test.js' },
  { name: '静的な検査：scanf の & の書き忘れを見逃す', file: 'src/engine/format-spec.js',
    from: "    return { ok: (t) => isPointer(t) && kinds.includes(t.to.kind), name: `${'di'.includes(conv) ? sname : uname} *` };",
    to: "    return { ok: (t) => !isPointer(t) || kinds.includes(t.to.kind), name: `${'di'.includes(conv) ? sname : uname} *` };", test: 'tests/check.test.js' },
  { name: '静的な検査：指す先の型が違うポインタを通す', file: 'src/engine/check.js',
    from: '    if (isPointer(to) && isPointer(from) && (isVoid(to.to) || sameType(to, from))) return;', to: '    if (isPointer(to) && isPointer(from)) return;', test: 'tests/check.test.js' },

  // printf の書式（tests/format.test.js。Phase 2）
  { name: '書式：%#g の小数点を落とす', file: 'src/engine/format.js',
    from: "  const point = (t) => (alt && !t.includes('.') ? `${t}.` : t);", to: '  const point = (t) => t;', test: 'tests/format.test.js' },
  { name: '書式：小数の丸めを、偶数への丸めでなく 5 の切り上げにする', file: 'src/engine/format.js',
    from: '  if (2n * r > den || (2n * r === den && (q & 1n))) q += 1n;', to: '  if (2n * r >= den) q += 1n;', test: 'tests/format.test.js' },
  { name: '書式：%h の短い整数に切り詰めない', file: 'src/engine/builtins.js',
    from: "    const bits = len === 'hh' ? 8 : len === 'h' ? 16 :", to: "    const bits = len === 'hh' ? 32 : len === 'h' ? 32 :", test: 'tests/format.test.js' },

  // 関数の中の static の変数（ADR-002 の Phase 2 の追記）
  { name: 'static：呼び出しのたびに宣言を実行し直す', file: 'src/engine/interpreter.js',
    from: '（gcc も同じ）\n            if (s.localStatic) { i++; continue; }', to: '（gcc も同じ）', test: 'tests/oracle.test.js' },

  // C の値の見せ方の仕上げ（ADR-006）
  { name: '見せ方：後置の演算子の左のポインタにかっこを付けない', file: 'src/engine/interpreter.js',
    from: '    if (node.postfixOperand && isPtr(v)) v = { ...v, paren: true };', to: '', test: 'tests/adr-examples.test.js' },
  { name: '見せ方：関数に渡す配列を先頭のポインタとして見せない', file: 'src/engine/interpreter.js',
    from: '    if (node.showDecayed && Array.isArray(v) && v.__c) v = makePtr(v, 0, node.ctype.of);', to: '', test: 'tests/adr-examples.test.js' },

  // 注意（ADR-007）
  { name: '注意：使わない変数を見逃す', file: 'src/engine/notices.js',
    from: "        this.add(notice(at, 'unused-variable', `unused variable '${name}'`, `変数 ${name} は使われていません`));", to: '', test: 'tests/notices.test.js' },
  { name: '注意：++ を「使った」と数えない', file: 'src/engine/notices.js',
    from: "        if (node.operator === '=') { this.store(node.left); this.walk(node.right); return; }", to: "        { this.store(node.left); this.walk(node.right); return; }", test: 'tests/notices.test.js' },
  { name: '注意：字下げだけの本体を見逃す', file: 'src/engine/notices.js',
    from: '          || (B.line > G.line && N.line > B.line && N.column === B.column)', to: '', test: 'tests/notices.test.js' },

  // 構文エラーを gcc と同じ順で知らせる（ADR-001 の追記、Phase 2）
  { name: '構文エラー：誤りを含む文を探して関数の定義まで上がる（以前の不具合）', file: 'src/engine/parse.js',
    from: "    if (['CompoundStatement', 'ForStatement',", to: "    if (['ForStatementX',", test: 'tests/parse.test.js' },
  { name: '構文エラー：for の「)」の忘れを見逃す', file: 'src/engine/structure.js',
    from: "          this.expect(')', '「)」が必要です（for のかっこが閉じていません）');", to: "          if (this.isOp(')')) this.next();", test: 'tests/compile-errors.test.js' },
  { name: '構文エラー：「;」を前の字句の直後で知らせない', file: 'src/engine/structure.js',
    from: "const AFTER_PREV = new Set([';', ')', ']']);", to: 'const AFTER_PREV = new Set([]);', test: 'tests/compile-errors.test.js' },

  // 画面への見せ方（ADR-005）
  { name: 'ポインタ：配列の要素でなく箱の全体を指す', file: 'src/engine/memory.js',
    from: '      return { target: obj, key: i, path: `${path}[${i}]` };', to: '      return { target: obj, key: null, path: `${path}[${i}]` };', test: 'tests/adr-examples.test.js' },

  { name: 'C++：継承などを「まだ対応していません」で止めない（継承を黙って読み飛ばしていた。ADR-009 の追記 5d）', file: 'src/engine/parse.js',
    from: "  if (lang === 'cpp') cppUnsupported(ctx, tree);", to: '', test: 'tests/cpp.test.js' },
  { name: '画面：C++ 版でどこも指さないポインタを NULL と書く（ADR-009 の追記 5d）', file: 'src/lang/cpp.js',
    from: "makeValueModel('nullptr')", to: "makeValueModel('NULL')", test: 'tests/adr-examples.test.js' },
  { name: '画面：long の値を JSON にできない（long の配列がいつも変わったように見える。ADR-009 の追記 5d）', file: 'src/lang/c.js',
    from: "if (!Object.hasOwn(BigInt.prototype, 'toJSON')) {", to: 'if (false) {', test: 'tests/adr-examples.test.js' },
  { name: 'qsort：左半分を n / 2 個でなく、多いほうにする（glibc と比べる順が変わる。ADR-010）', file: 'src/engine/interpreter.js',
    from: '    let n1 = Math.floor(cnt / 2), n2 = cnt - n1;\n    yield msort(lo, n1);', to: '    let n1 = Math.ceil(cnt / 2), n2 = cnt - n1;\n    yield msort(lo, n1);', test: 'tests/adr-examples.test.js' },
  { name: '見せ方：void * を要素の所で止めない（&s[0].name[0] と書く。ADR-010）', file: 'src/engine/memory.js',
    from: "      if (p.to.kind === 'void' && off === i * es) return { target: obj, key: i, path: `${path}[${i}]` };\n", to: '', test: 'tests/adr-examples.test.js' },
  { name: 'std::sort：挿入ソートに切り替える数を 16 でなく 15 にする（libstdc++ と比べる順が変わる。ADR-010 の追記）', file: 'src/engine/stdsort.js',
    from: 'const THRESHOLD = 16;', to: 'const THRESHOLD = 15;', test: 'tests/stdsort.test.js' },
  { name: 'std::sort：動かした元の std::string を空にしない（ADR-010 の追記 例 9）', file: 'src/engine/interpreter.js',
    from: '  if (isCppString(v)) return new CppString([]);\n', to: '', test: 'tests/adr-examples.test.js' },
  { name: 'ラムダ式：値のキャプチャを、作った時点のコピーでなく参照にする（ADR-010 の追記 例 10）', file: 'src/engine/interpreter.js',
    from: '    if (c.byRef) {\n      const p = yield addrOf(at, env, rt, d, cd);', to: '    if (true) {\n      const p = yield addrOf(at, env, rt, d, cd);', test: 'tests/adr-examples.test.js' },
  { name: 'ラムダ式：キャプチャしていない外の変数を使えてしまう（ADR-010 の追記 例 12）', file: 'src/engine/check.js',
    from: "    if (!ctx.captureDefault) return { kind: 'uncaptured', name };\n", to: '', test: 'tests/adr-examples.test.js' },
  { name: '継承：基底クラスのフィールドを、基底クラスの後ろの詰め物の所から置かない（sizeof が g++ と変わる。ADR-011）', file: 'src/engine/types.js',
    from: "  let off = base.fields.length === 0 && !base.polymorphic ? 0 : podBase ? base.size : dataEnd;", to: "  let off = base.fields.length === 0 && !base.polymorphic ? 0 : base.size;", test: 'tests/adr-examples.test.js' },
  { name: '仮想関数：実際の型でなく、書いた型の関数を呼ぶ（ADR-011 例 4）', file: 'src/engine/interpreter.js',
    from: '  if (m.vsig) {\n    const obj = locate(thisPtr, m.owner, node.loc).get();', to: '  if (false) {\n    const obj = locate(thisPtr, m.owner, node.loc).get();', test: 'tests/adr-examples.test.js' },
  { name: '仮想関数：作っている途中も派生クラスの関数を呼ぶ（ADR-011 例 4）', file: 'src/engine/interpreter.js',
    from: '  if ((fn.isCtor || fn.isDtor) && thisPtr) setDynamic(thisPtr, fn.owner);', to: '', test: 'tests/adr-examples.test.js' },
  { name: '継承：基底クラスの private を派生クラスから使えてしまう（ADR-011 例 3）', file: 'src/engine/check.js',
    from: "      if (here === owner || (access === 'protected' && isBaseOf(owner, here))) return true;", to: '      if (here === owner || isBaseOf(owner, here)) return true;', test: 'tests/adr-examples.test.js' },
  { name: '演算子の多重定義：クラスのオブジェクトの + を、演算子の関数の呼び出しにしない（ADR-012 例 1）', file: 'src/engine/check.js',
    from: "        const oc = this.ast.lang === 'cpp' ? this.operatorCall(e, e.operator, [e.left, e.right]) : null;", to: '        const oc = null;', test: 'tests/adr-examples.test.js' },
  { name: '演算子の多重定義：sort でメンバーの operator< の this を渡さない（ADR-012 例 3）', file: 'src/engine/interpreter.js',
    from: "    if (c.kind === 'operator' && c.owner) {   // a.operator<(b)", to: "    if (false) {   // a.operator<(b)", test: 'tests/adr-examples.test.js' },
  { name: 'メンバーの初期値：コンストラクタで使わない（ADR-011 例 8）', file: 'src/engine/interpreter.js',
    from: '    const it = fn.initList.find(x => x.field === f) ?? (f.defaultInit ? { ...f.defaultInit, field: f } : null);', to: '    const it = fn.initList.find(x => x.field === f);', test: 'tests/adr-examples.test.js' },
  { name: '参照を返す関数：場所でなく値を返す（ADR-013 例 1）', file: 'src/engine/interpreter.js',
    from: '      if (isRef(fn.returnType) && !isStream(fn.returnType.to)) {\n        const ref = yield refTo(', to: '      if (false) {\n        const ref = yield refTo(', test: 'tests/adr-examples.test.js' },
  { name: '比べる道具：同じ行から次の関数を呼ぶときも、戻った所で記録する（ADR-013）', file: 'tests/tools/state-changes.js',
    from: '&& !callsAgainOnLine(trace, i)) returnedTo.add(key);', to: ') returnedTo.add(key);', test: 'tests/line-state.test.js' },
  { name: '画面：関数の配列をフレームの中に描かない', file: 'src/lang/c.js',
    from: "  inFrame: (v) => (isArr(v) || isStructVal(v)) && (v.__c.region === 'stack' || v.__c.region === 'static'),",
    to: '  inFrame: () => false,', test: 'tests/ui-memory.test.js' },

  // ハーネス（HAR-005・HAR-007・HAR-010）
  { name: 'hook：運用中のリポジトリの Edit を止めない', file: '.claude/hooks/protect-production.py',
    from: '        if name:\n            deny(REASON.format(name=name))\n        return', to: '        return', test: 'tests/harness.test.js' },
  { name: 'hook：pkill -f を止めない', file: '.claude/hooks/command-guard.py', from: '           for w in commands_of(command)):', to: '           for w in []):', test: 'tests/harness.test.js' },
  { name: 'hook：共有のリポジトリの git add -A を止めない（HAR-029、台帳 XR-013）', file: '.claude/hooks/command-guard.py',
    from: '    bulk = bulk_stage_in_other_repo(command, cwd)\n', to: '    bulk = []\n', test: 'tests/harness.test.js' },
  { name: 'hook：同じコマンドの中の書き換え＋コミットを止めない', file: '.claude/hooks/commit-gate.py',
    from: 'def writes_before_commit(command):\n', to: 'def writes_before_commit(command):\n    return False\n', test: 'tests/harness.test.js' },
  { name: 'hook：コミットの前に印を照らし合わせない', file: '.claude/hooks/commit-gate.py',
    from: '                r = check("coverage")\n                if not r.get("ok"):', to: '                r = check("coverage")\n                if False:', test: 'tests/harness.test.js' },

  // 文書の約束（2-4）
  { name: 'test:dom：抜ける前に配信のサーバーを止めない（HAR-017）', file: 'scripts/capture-dom.mjs',
    from: 'for (const ctx of servers) await ctx.dispose();\n', to: '', test: 'tests/harness.test.js' },
  { name: 'テストのデータ：引数の中の 2 つの関数の呼び出しを見逃す（HAR-018）', file: 'tests/eval-order.test.js',
    from: 'if (parts.filter(callsUser).length >= 2)', to: 'if (parts.filter(callsUser).length >= 3)', test: 'tests/eval-order.test.js' },
  { name: 'マニュアル：日本語版だけ「まだ使えないもの」を直し忘れる（HAR-019）', file: 'manual/cpp/manual.html',
    from: '・<code>friend</code>、', to: '、', test: 'tests/manual.test.js' },   // 消す項目は、まだ使えないものに残っているもの（Phase 9 で operator() を外した）
  { name: '文書：例のテストのない ADR', file: 'docs/adr/ADR-099-probe.md', from: null, to: '# ADR-099\n\n## 利用者に見える例\n', test: 'tests/docs.test.js' },
  { name: '文書：索引にない HAR', file: 'docs/harness/HAR-099-probe.md', from: null, to: '# HAR-099\n', test: 'tests/docs.test.js' },
  // 他のリポジトリに関わる課題の台帳（HAR-016）
  { name: '文書：台帳の番号のない、他のリポジトリに回した課題', file: 'docs/adr/ADR-098-probe.md', from: null,
    to: '# ADR-098\n\n## 影響\n\n- 画面の変更になるので、使ってみてから決める\n', test: 'tests/docs.test.js' },
  { name: 'hook：台帳の済みの項目も見せる', file: '.claude/hooks/cross-repo-ledger.py',
    from: 'if not meta or meta.get("status") != "open":', to: 'if not meta:', test: 'tests/harness.test.js' },
  { name: 'hook：heredoc のコミットのメッセージの test:dom を読まない', file: '.claude/hooks/commit-gate.py',
    from: 'if n and "test:dom" not in raw:', to: 'if n and "test:dom" not in command:', test: 'tests/harness.test.js' },
  // 正の文書と写し・引継ぎの大きさ（HAR-021）
  { name: '文書：ADR を足しても、写しの反映済みの印を上げない', file: 'docs/adr/ADR-097-probe.md', from: null, to: '# ADR-097\n', test: 'tests/docs.test.js' },
  // 台帳を使う文書のテストを、一時的な作業ツリーでも飛ばさない（HAR-030、台帳 XR-014）
  { name: '文書：台帳にない番号（XR-NNN）を引継ぎに書く', file: 'docs/handoff.md', from: '\n### 今の状態\n', to: '\n### 今の状態\n\n- 台帳 XR-999 の probe\n', test: 'tests/docs.test.js' },
  { name: '文書：引継ぎに古い「0.」の節を残す', file: 'docs/handoff.md', from: '\n## 0. 最新', to: "\n## 0'. 前のセッション\n\n## 0. 最新", test: 'tests/docs.test.js' },
  // 文書だけのコミットの前に文書のテストを流す（HAR-022）
  { name: 'hook：文書を変えたコミットの前に、文書のテストを流さない', file: '.claude/hooks/commit-gate.py',
    from: 'if any(f.startswith(DOCS_PATHS) for f in files):', to: 'if False:', test: 'tests/harness.test.js' },
  // 画面の作業ブランチのタグの前の印は、タグを作るときだけ求める（一覧を見るだけの形を止めない。HAR-041、台帳 XR-042）
  { name: 'hook：タグの一覧の形（--sort・--contains など）も、タグを作る形とみなす', file: '.claude/hooks/commit-gate.py',
    from: '    if any(a.split("=")[0] in TAG_LIST_OPTS or (a.startswith("-n") and a[2:].isdigit()) for a in args):\n        return False\n', to: '', test: 'tests/harness.test.js' },
  { name: 'hook：タグの選択肢の値（-m のメッセージ）を、タグの名前とみなさない', file: '.claude/hooks/commit-gate.py',
    from: '        if a in TAG_VALUE_OPTS:\n            skip = True\n            continue\n', to: '', test: 'tests/harness.test.js' },
  { name: '文書：agentic-coding-notes のファイルを、このリポジトリのファイルとして探す', file: 'tests/docs.test.js',
    from: '|agentic-coding-notes|画面（', to: '|画面（', test: 'tests/docs.test.js' },
  // ポートがふさがっていたら次のポート（HAR-023）
  { name: '道具：ポートがふさがっていても次のポートを試さない', file: 'scripts/lib/serve-free.mjs',
    from: "if (!/address already in use/.test(e.message) || i === tries - 1) throw e;", to: 'throw e;', test: 'tests/harness.test.js' },
  // 画面の回帰テストのキャッシュ（HAR-024）
  { name: 'キャッシュ：画面の未追跡のファイルを鍵に入れない', file: 'scripts/lib/dom-cache.mjs',
    from: "for (const f of gitOut(dir, 'ls-files', '--others', '--exclude-standard')", to: "for (const f of gitOut(dir, 'ls-files', '--others', '--exclude-standard', '--', '/nothing')", test: 'tests/harness.test.js' },
  { name: 'キャッシュ：古い鍵を消さない', file: 'scripts/lib/dom-cache.mjs',
    from: 'for (const { k } of keys.slice(KEEP))', to: 'for (const { k } of [])', test: 'tests/harness.test.js' },
  // ?code= のサンプルを読み終えてから実行する（HAR-025。台帳 XR-011）
  { name: '取り込み：?code= のサンプルを読み終える前に実行する', file: 'scripts/lib/dom-capture.mjs',
    from: '  await waitForCode(page, url);', to: '', test: 'tests/harness.test.js' },
  // 運用中のリポジトリを守る hook の誤り（HAR-026。台帳 XR-012）
  { name: 'hook：heredoc の中身をコマンドと読む', file: '.claude/hooks/protect-production.py',
    from: 'for seg in split_segments(strip_heredocs(command)):', to: 'for seg in split_segments(command):', test: 'tests/harness.test.js' },
  { name: 'hook：引用符の中の文字をリダイレクト・区切りと読む（HAR-035、台帳 XR-023）', file: '.claude/hooks/protect-production.py',
    from: '            else:\n                out.append("_")', to: '            else:\n                out.append(ch)', test: 'tests/harness.test.js' },
  { name: 'hook：引用符の中の ; ・ | で区切る（HAR-035、台帳 XR-023）', file: '.claude/hooks/protect-production.py',
    from: 'for m in re.finditer(r"&&|\\|\\||;|\\||\\n", masked):', to: 'for m in re.finditer(r"&&|\\|\\||;|\\||\\n", command):', test: 'tests/harness.test.js' },
  { name: 'hook：兄弟のタグの一覧を止める', file: '.claude/hooks/protect-production.py',
    from: 'if sub == "tag" and (not rest', to: 'if False and (not rest', test: 'tests/harness.test.js' },
  // セッションの始まりに引継ぎを見せる（HAR-027）
  { name: 'hook：セッションの始まりに、引継ぎの古い節まで見せる', file: '.claude/hooks/handoff-show.py',
    from: 'if lines[i].startswith("## ")), len(lines))', to: 'if False), len(lines))', test: 'tests/harness.test.js' },
  // 文書だけの push では CI を走らせない（HAR-028）
  { name: 'CI：マニュアルの push でも走らせない', file: '.github/workflows/ci.yml',
    from: "      - '*.md'\n", to: "      - '*.md'\n      - 'manual/**'\n", test: 'tests/harness.test.js' },
  { name: 'CI：push の実行が公開の実行を取り消す', file: '.github/workflows/ci.yml',
    from: '-${{ github.ref }}-${{ github.event_name }}', to: '-${{ github.ref }}', test: 'tests/harness.test.js' },
  // 引継ぎ（HAR-020）
  { name: 'hook：引継ぎより新しい作業中のファイルを見ない', file: '.claude/hooks/handoff-gate.py',
    from: 'if os.path.isfile(full) and os.path.getmtime(full) > handoff_time:', to: 'if False:', test: 'tests/harness.test.js' },
  { name: 'hook：引継ぎに触れないコミットを見ない', file: '.claude/hooks/handoff-gate.py',
    from: 'if HANDOFF not in touched.split("\\n") and int(ct) > handoff_time:', to: 'if False:', test: 'tests/harness.test.js' },
  // 書き込みの追跡（ADR-017、台帳 XR-019）：知らせ忘れると、使い回した写しが古いまま表示される
  ...[
    ['vector の push_back を知らせない', 'src/engine/interpreter.js', "      v.push(x);\n      noteHeapWrite();\n      if (x?.th", "      v.push(x);\n      if (x?.th"],
    ['要素・フィールドへの書き込みを知らせない', 'src/engine/memory.js', 'set: (v) => { noteHeapWrite(block); holder[key] = v; }', 'set: (v) => { holder[key] = v; }'],
    ['static の変数のスコープを、ほかのスコープと同じに数える', 'src/engine/interpreter.js', "new TrackedMap(this, kind === 'static')", 'new TrackedMap(this, false)'],
    ['スコープの終わり（箱がなくなる）を知らせない', 'src/engine/interpreter.js', '  if (scope.blocks.length) noteHeapWrite();', '  if (false) noteHeapWrite();'],
    ['ラムダ式のノードへの書き足しを知らせない', 'src/engine/interpreter.js', '  if (!L.fnObj) noteHeapWrite();', '  if (false) noteHeapWrite();'],
    ['写しの使い回しで、書き込みの後かを見ない', 'src/engine/write-tracking.js', '#cached(k) { return this.stamps.get(k) === writeEpoch ?', '#cached(k) { return this.stamps.has(k) ?'],
  ].map(([name, file, from, to]) => ({ name: `書き込みの追跡：${name}`, file, from, to, test: 'tests/write-tracking.test.js' })),
  // 呼び出しの深さの上限で、画面が動く（HAR-033、台帳 XR-021）
  { name: '評価器：呼び出しの深さの上限をなくす（止まらない再帰が、深くなりすぎたと説明せずに最大ステップ数で止まる）', file: 'src/engine/interpreter.js',
    from: 'export const MAX_CALL_DEPTH = 3000;', to: 'export const MAX_CALL_DEPTH = Infinity;', test: 'tests/ui-deep-recursion.test.js' },
  // 深い再帰の画面のテストを単独で流す（HAR-043）
  ...[
    ['単独で流すテストを、ほかと並べて流す', "f.endsWith('.test.js') && !ALONE_TESTS.includes(f)", "f.endsWith('.test.js')"],
    ['後回しにしても、全部を確かめた印を書く', "deferAlone ? 'coverage-part' : 'coverage'", "'coverage'"],
    ['後回しにした確認のあとでソースが変わっても、印を仕上げる', '  if (!r.ok) return false;', '  if (!r.stamp) return false;'],
  ].map(([name, from, to]) => ({ name: `単独のテスト：${name}`, file: 'scripts/lib/alone-tests.mjs', from, to, test: 'tests/harness.test.js' })),
  // 見張りが自分に当たる（HAR-034、台帳 XR-022）
  { name: 'hook：while・until の条件の pgrep -f を止めない', file: '.claude/hooks/command-guard.py',
    from: '    if pgrep_full_in_wait(command):', to: '    if False:', test: 'tests/harness.test.js' },
  { name: 'hook：[ ] で自分に当たらない pgrep -f の待ちも止める', file: '.claude/hooks/command-guard.py',
    from: '            if "[" not in p.group(2):', to: '            if True:', test: 'tests/harness.test.js' },
  { name: 'hook：pgrep -f の結果をそのまま kill に渡す形を止めない', file: '.claude/hooks/command-guard.py',
    from: '    if pgrep_full_into_kill(command):', to: '    if False:', test: 'tests/harness.test.js' },
  // 共有のリポジトリの push（HAR-032）
  { name: 'hook：共有のリポジトリの push を、ほかのコマンドとつないでも止めない', file: '.claude/hooks/command-guard.py',
    from: '    if other_push and other_push[1]:', to: '    if False:', test: 'tests/harness.test.js' },
  // テンプレート（ADR-018、台帳 XR-025）
  { name: 'テンプレート：型引数が 1 つに決まらなくても止めない', file: 'src/engine/check.js',
    from: '    if (have && !sameType(have, A)) return { conflict: P.name, a: have, b: A };', to: '', test: 'tests/compile-errors.test.js' },
  { name: 'テンプレート：< > に書いた型パラメータも引数から推論する', file: 'src/engine/check.js',
    from: '    if (fixed.has(P.name)) return null;', to: '', test: 'tests/adr-examples.test.js' },
  { name: 'テンプレート：呼び出しの名前に型引数を付けない', file: 'src/engine/parse.js',
    from: '        fn.id = { ...fn.id, name: key };', to: '', test: 'tests/adr-examples.test.js' },
  { name: '作り方：string(3, \'x\') を同じ文字の並びにしない', file: 'src/engine/check.js',
    from: '            e.fill = true;', to: '', test: 'tests/adr-examples.test.js' },
  { name: '作り方：P p = P{…}; で { } で書いたことを落とす', file: 'src/engine/check.js',
    from: '{ brace = d.init.brace; d.ctorArgs', to: '{ d.ctorArgs', test: 'tests/adr-examples.test.js' },
  // return で移す（ADR-019）
  { name: '移す：値の引数を返しても移さない', file: 'src/engine/check.js',
    from: '    for (const r of named) if (auto(r) && !r.info.isConst) r.s.moveOut = true;', to: '', test: 'tests/adr-examples.test.js' },
  { name: '移す：const の引数も移す', file: 'src/engine/check.js',
    from: 'if (auto(r) && !r.info.isConst) r.s.moveOut', to: 'if (auto(r)) r.s.moveOut', test: 'tests/adr-examples.test.js' },
  { name: '移す：別々のローカル変数を返す関数も NRVO にする', file: 'src/engine/check.js',
    from: 'named.every(r => r.info === first) && auto(named[0])', to: 'auto(named[0])', test: 'tests/adr-examples.test.js' },
  // 写すコンストラクタ（ADR-020）
  { name: '写す：写すコンストラクタを呼ぶ印を付けない', file: 'src/engine/check.js',
    from: '    if (isStruct(t) && e.lvalue && needsCopyCall(t)) e.copyCtor = true;', to: '', test: 'tests/adr-examples.test.js' },
  { name: '写す：フィールドのクラスの写すコンストラクタを呼ばない', file: 'src/engine/interpreter.js',
    from: "    if ((f.owner ?? st) !== st || !needsCopyCall(f.type)) continue;", to: '    continue;', test: 'tests/adr-examples.test.js' },
  { name: '写す：vector の要素の写すコンストラクタを止めない', file: 'src/engine/check.js',
    from: "    if (info.kind === 'var') { this.copyUnsupported(", to: "    if (false) { this.copyUnsupported(", test: 'tests/cpp.test.js' },
  // クラスの配列（ADR-021）
  { name: '配列：クラスの配列の要素を作らない', file: 'src/engine/interpreter.js',
    from: '        if (decl.arrayElem) (yield constructArray(env, env.bindings.get(name), decl, rt, d, callDepth));', to: '', test: 'tests/adr-examples.test.js' },
  { name: '配列：クラスの配列のデストラクタを前の要素から呼ぶ', file: 'src/engine/interpreter.js',
    from: '      for (let i = box.n - 1; i >= 0; i--) yield destroy(', to: '      for (let i = 0; i < box.n; i++) yield destroy(', test: 'tests/adr-examples.test.js' },
  { name: '配列：フィールドの配列の要素を作らない', file: 'src/engine/interpreter.js',
    from: "    if (arrayClass(f.type)) { yield constructElements(", to: "    if (false) { yield constructElements(", test: 'tests/adr-examples.test.js' },
  // メンバーの初期値と { } の初期化（ADR-022）
  { name: '初期化：配列のフィールドの書かなかった要素を 0 にしない', file: 'src/engine/interpreter.js',
    from: '      v = a ? convert((yield rv(a, env, rt, d, cd)), decay(a.ctype), et, a.loc) : zeroOf(et);', to: '      if (!a) continue;\n      v = convert((yield rv(a, env, rt, d, cd)), decay(a.ctype), et, a.loc);', test: 'tests/adr-examples.test.js' },
  { name: '初期化：Tag tag = Tag("t"); で作る式をそのまま引数にする', file: 'src/engine/check.js',
    from: "if (di.args.length === 1 && a.type === 'ConstructExpression' && a.ctype === f.type) di.args = a.args;", to: '', test: 'tests/adr-examples.test.js' },
  { name: '初期化：= のない { } の配列を宣言として読み直さない', file: 'src/engine/parse.js',
    from: "      case 'FunctionDefinition': return [this.arrayBraceDecl(n, true) ?? this.functionDef(n)];", to: "      case 'FunctionDefinition': return [this.functionDef(n)];", test: 'tests/oracle.test.js' },
  // static のメンバー（ADR-023）
  { name: 'static：メンバー関数の中の count を static のメンバーとして引かない', file: 'src/engine/check.js',
    from: "      if (sr) return { kind: 'static', ...sr };", to: '', test: 'tests/adr-examples.test.js' },
  { name: 'static：static のメンバー関数にも this を作る', file: 'src/engine/interpreter.js',
    from: '  if (fn.owner && !fn.isStatic) {', to: '  if (fn.owner) {', test: 'tests/adr-examples.test.js' },
  { name: 'static：定義のない static のメンバーを使っても止めない', file: 'src/engine/check.js',
    from: '      const sm = st.cls?.statics?.find(x => x.used && !x.defined);', to: '      const sm = null;', test: 'tests/adr-examples.test.js' },
  // const への代入（ADR-024）
  { name: 'const：const の変数への代入を止めない', file: 'src/engine/check.js',
    from: '    const ro = e.lvalue && this.readOnly(e);', to: '    const ro = null;', test: 'tests/adr-examples.test.js' },
  { name: 'const：const char *names[2] の要素（ポインタ）への代入も止める', file: 'src/engine/check.js',
    from: '      while (isArray(t)) t = t.of;   // const char *names[3]', to: '      // const char *names[3]', test: 'tests/adr-examples.test.js' },
  { name: 'const：const のメンバー関数の中のフィールドを見ない', file: 'src/engine/check.js',
    from: '        if (!this.fn?.constMethod) return null;', to: '        return null;', test: 'tests/adr-examples.test.js' },
  // const の string・vector・map・クラスのオブジェクト（ADR-025）
  { name: 'const：const のオブジェクトで const でないメンバー関数を呼んでも止めない', file: 'src/engine/check.js',
    from: '    if (!ov.isStatic && !ov.isConst) {', to: '    if (false) {', test: 'tests/adr-examples.test.js' },
  { name: 'const：const の vector・文字列の要素を書き換えられない場所としない', file: 'src/engine/check.js',
    from: '    if (e.computed && (e.vecIndex || e.stringIndex)) {', to: '    if (false) {', test: 'tests/adr-examples.test.js' },
  { name: '範囲 for：フィールドの vector の要素を、オブジェクトの中から数える', file: 'src/engine/interpreter.js',
    from: '      : isVector(t) ? (i) => elemPtrOf(obj, i, t.of)', to: '', test: 'tests/adr-examples.test.js' },
  // const へのポインタの指す先（ADR-026）
  { name: 'const：const int *p の *p を書き換えられない場所としない', file: 'src/engine/check.js',
    from: "    if (e.type === 'UnaryExpression' && e.operator === '*') {   // *p", to: "    if (false) {   // *p", test: 'tests/adr-examples.test.js' },
  { name: 'const：const へのポインタの -> のフィールドを見ない', file: 'src/engine/check.js',
    from: " || this.pointeeConst(e.object) : !!this.readOnly(e.object);", to: " : !!this.readOnly(e.object);", test: 'tests/adr-examples.test.js' },
  { name: 'const：int *const p のポインタそのものを書き換えられるとする', file: 'src/engine/check.js',
    from: "      if (b.selfConst) return", to: "      if (false) return", test: 'tests/adr-examples.test.js' },
  // const を指すポインタを const を指さないポインタに入れる（ADR-027）
  { name: 'const：const を指すポインタを int * に入れても止めない', file: 'src/engine/check.js',
    from: "    if (toConst === false && isPointer(to) && isPointer(from)", to: "    if (false && isPointer(to) && isPointer(from)", test: 'tests/adr-examples.test.js' },
  { name: 'const：標準ライブラリの const を指す引数を、const を指さないとする', file: 'src/engine/check.js',
    from: "    if (e.callee.builtin) return (CONST_PARAMS[e.callee.builtin] ?? []).includes(i);", to: "    if (e.callee.builtin) return false;", test: 'tests/adr-examples.test.js' },
  { name: 'const：代入の左辺の const を見ない', file: 'src/engine/check.js',
    from: "    return traceable(x) ? this.constBase(x) : undefined;", to: "    return traceable(x) ? false : undefined;", test: 'tests/adr-examples.test.js' },
  // 評価器のジェネレーター＋トランポリン（ADR-016）
  { name: '評価器：文の終わりの一時的なオブジェクトを壊す呼び出しの yield を付け忘れる', file: 'src/engine/interpreter.js',
    from: '      yield destroyTemps(rt, d, callDepth);   // 文の終わり', to: '      destroyTemps(rt, d, callDepth);   // 文の終わり', test: 'tests/trampoline.test.js' },
  { name: '評価器：呼び出しの深さの上限を外す', file: 'src/engine/interpreter.js',
    from: '  if (callDepth + 1 > MAX_CALL_DEPTH) {', to: '  if (false) {', test: 'tests/ub.test.js' },
  // わざと壊す確認そのものの選び方（HAR-036、台帳 XR-034）。壊す場所の文字列は、この表の中に同じ並びで書かない
  // （表もこのファイルにあるので 2 か所になる。' + ' で分ける）
  ...[
    ['テストのファイルが変わっても流し直さない', 'scripts/mutation-check.mjs', 'for (const f of [m.file, ' + 'm.test]) if', 'for (const f of [m.file]) if'],
    ['コミットするテストのファイルに関わる通りを選ばない', 'scripts/mutation-check.mjs', '(f === m.file || ' + 'f === m.test ||', '(f === m.file ||'],
    ['前に通った鍵と比べず、新しい通りだけを流す', 'scripts/mutation-check.mjs', '&& keys[m.name] ' + '!== mutationKey(m, root));', '&& !(m.name in keys));'],
    ['見逃した通りの鍵を印に残す', 'scripts/mutation-check.mjs', ' && !drop.' + 'includes(n)));', '));'],
    ['コミットの前に通りの印を照らし合わせない', '.claude/hooks/commit-gate.py', 'r = mutation_status(files)\n            if not r.get("ok"):', 'r = mutation_status(files)\n            if False:'],
    ['全部を流してから 1 日たっても知らせない', '.claude/hooks/handoff-show.py', 'timedelta(days=1)', 'timedelta(days=7)'],
    // 一時的な作業ツリーの片付け（HAR-037）
    ['前の回が残した作業ツリーを片付けない', 'scripts/mutation-check.mjs', 'return m && !(m[1] && ' + 'alive(Number(m[1])));', 'return false;'],
    ['テストを止めるとき、node --test の親だけを止める', 'scripts/mutation-check.mjs', "try { process.kill(-p.pid, " + "'SIGKILL'); }", "try { process.kill(p.pid, 'SIGKILL'); }"],
  ].map(([name, file, from, to]) => ({ name: `わざと壊す確認：${name}`, file, from, to, test: 'tests/harness.test.js' })),
  // 画面が JS のエンジンから読み込む名前を集める（HAR-038）
  { name: 'ビルド：JS のエンジンの代わりで、as の別名を名前と読む', file: 'scripts/build.mjs',
    from: "const name = part.trim().split(/\\s+as\\s+/)[0];", to: 'const name = part.trim().split(/\\s+/).pop();', test: 'tests/harness.test.js' },
  { name: 'ビルド：JS のエンジンの代わりで、入れ子のディレクトリを見ない', file: 'scripts/build.mjs',
    from: 'if (e.isDirectory()) walk(join(d, e.name));', to: 'if (e.isDirectory()) continue;', test: 'tests/harness.test.js' },
  // 共有のリポジトリのブランチの push は、確かめたコミットを名指しする（HAR-040）
  { name: 'hook：共有のリポジトリで、名指ししないブランチの push を止めない', file: '.claude/hooks/command-guard.py',
    from: '    if other_push and unpinned_branch_push(other_push[0], other_push[2]):', to: '    if False:', test: 'tests/harness.test.js' },
  { name: 'hook：共有のリポジトリで、行き先だけの push（今のブランチ）を名指しとみなす', file: '.claude/hooks/command-guard.py',
    from: '        return True       # 今のブランチを、その時の先頭まで出す', to: '        return False', test: 'tests/harness.test.js' },
  // 範囲 for の構造化束縛（ADR-029。台帳 XR-054）
  { name: '構造化束縛：auto & の名前を参照にせず写しにする（map の値を書き換えられない）', file: 'src/engine/interpreter.js',
    from: "isRef(b.type) ? { __type__: 'CRef', ptr: mp, to: part.type } : load(mp, part.type, node.bindNames[j].loc)", to: 'load(mp, part.type, node.bindNames[j].loc)', test: 'tests/adr-examples.test.js' },
  { name: '構造化束縛：for の行に戻った所で名前を消す（gdb と変数の状態がずれる）', file: 'src/engine/interpreter.js',
    from: '      if (isMap(t) && !parts) lenv.bindings.delete(name);', to: '      if (isMap(t)) for (const n of parts ? node.bindNames.map(b => b.name) : [name]) lenv.bindings.delete(n);', test: 'tests/line-state.test.js' },
  // 範囲 for の外の構造化束縛の宣言（ADR-035）
  { name: '構造化束縛の宣言：auto & の名前を参照にせず写しにする（元の値を書き換えられない）', file: 'src/engine/interpreter.js',
    from: "    if (isRef(b.type)) { env.bindings.set(vname, { __type__: 'CRef', ptr: mp, to: part.type }); return; }", to: '', test: 'tests/adr-examples.test.js' },
  { name: '構造化束縛の宣言：auto & に一時的な値を渡しても止めない', file: 'src/engine/check.js',
    from: '    if (d.bindRef && !d.bindConst && !d.init.lvalue) {', to: '    if (false) {', test: 'tests/compile-errors.test.js' },
  { name: '構造化束縛の宣言：string などの写しでも「使っていません」と言う（g++ は言わない）', file: 'src/engine/notices.js',
    from: '      if (!d.bindRef && nonTrivial(d.elemType)) continue;', to: '', test: 'tests/notices.test.js' },
  { name: '構造化束縛の宣言：注意を写しでも unused と書く（set but not used と書かない）', file: 'src/engine/notices.js',
    from: "      if (d.bindRef || d.elemType?.kind === 'array') this.add(", to: '      if (true) this.add(', test: 'tests/adr-examples.test.js' },
  { name: '構造化束縛の宣言：3 重のテンプレートの宣言を読み直さない（式と読んで誤りと言う）', file: 'src/engine/parse.js',
    from: "        return this.templateDeclStatement(n) ?? this.exprStatementFrom(n.from, n.to);", to: "        return this.exprStatementFrom(n.from, n.to);", test: 'tests/oracle.test.js' },
  // priority_queue・set の自分で書いた比べ方（ADR-036）
  { name: '比べ方：set の木を組み替えない（赤黒木の形が本物と違い、比べる順がずれる）', file: 'src/engine/rbtree.js',
    from: '  while (x !== tree.root && x.parent.red) {', to: '  while (false) {', test: 'tests/line-state.test.js' },
  { name: '比べ方：set の節を消したあとに組み替えない（木の形が本物と違い、比べる順がずれる）', file: 'src/engine/rbtree.js',
    from: '  if (!y.red) {\n    while (x !== tree.root && (!x || !x.red)) {', to: '  if (false) {\n    while (x !== tree.root && (!x || !x.red)) {', test: 'tests/rbtree.test.js' },
  { name: '比べ方：set の節を消すとき、次の節と色を入れ替えない', file: 'src/engine/rbtree.js',
    from: '    [y.red, z.red] = [z.red, y.red];', to: '', test: 'tests/rbtree.test.js' },
  { name: '比べ方：set の erase の equal_range で下の端を先に探す（g++ は引数を右から求める）', file: 'src/engine/interpreter.js',
    from: '      while (xu) { if (lt(k, at(xu))) { yu = xu; xu = xu.left; } else xu = xu.right; }\n      last = yu;\n      let lo = y;\n      while (n) { if (!lt(at(n), k)) { lo = n; n = n.left; } else n = n.right; }\n      first = lo;',
    to: '      let lo = y;\n      while (n) { if (!lt(at(n), k)) { lo = n; n = n.left; } else n = n.right; }\n      first = lo;\n      while (xu) { if (lt(k, at(xu))) { yu = xu; xu = xu.left; } else xu = xu.right; }\n      last = yu;', test: 'tests/line-state.test.js' },
  { name: '比べ方：文字列リテラルだけの { } の set でも end() を手がかりにする（g++ 13 は範囲として渡す）', file: 'src/engine/interpreter.js',
    from: '        for (const x of xs) setInsertUser(v, vt, x, lt, rt, !literals);', to: '        for (const x of xs) setInsertUser(v, vt, x, lt, rt, true);', test: 'tests/line-state.test.js' },
  { name: '比べ方：set を写すときに木の形を写さない', file: 'src/engine/memory.js',
    from: '    if (v.__rb) attachTree(arr, cloneTree(v.__rb, arr));', to: '', test: 'tests/line-state.test.js' },
  { name: '比べ方：less・greater の型を要素の型の名前で使い回す（2 回目の実行で前の実行の構造体を指す）', file: 'src/engine/types.js',
    from: '  let t = m.get(of);\n  if (!t) m.set(of, (t = Object.freeze(new CType(\'cmp\'', to: '  let t = m.get(typeName(of));\n  if (!t) m.set(typeName(of), (t = Object.freeze(new CType(\'cmp\'', test: 'tests/adr-examples.test.js' },
  { name: '比べ方：set の比べ方の型の operator() に const がなくても止めない', file: 'src/engine/check.js',
    from: "      if (A === 'set' && !ov.node?.constMethod) {", to: '      if (false) {', test: 'tests/compile-errors.test.js' },
  { name: '比べ方：const のないメンバーの operator< を使う（g++ は const の要素で呼べないと言う）', file: 'src/engine/check.js',
    from: '&& param(ov.type.params[0]) && ov.node?.constMethod);', to: '&& param(ov.type.params[0]));', test: 'tests/compile-errors.test.js' },
  { name: 'emplace：コンストラクタのない構造体に同じ型の値 1 つを渡すのを誤りと言う', file: 'src/engine/check.js',
    from: '    if (same) arg = e.arguments[0];\n    else if (', to: '    if (false) arg = e.arguments[0];\n    else if (', test: 'tests/oracle.test.js' },
  { name: 'decltype を「まだ」と言わない（構文エラーと言う）', file: 'src/engine/parse.js',
    from: "            throw ctx.unsupported('decltype（ラムダ式の変数の", to: "            if (false) throw ctx.unsupported('decltype（ラムダ式の変数の", test: 'tests/check.test.js' },
  // priority_queue・set のラムダ式の比べ方（ADR-037）
  { name: 'ラムダ式の比べ方：写すときに比べ方のラムダ式を写さない', file: 'src/engine/memory.js',
    from: '    if (v.__cmp) attachComparator(arr, v.__cmp);', to: '', test: 'tests/oracle.test.js' },
  { name: 'ラムダ式の比べ方：ラムダ式を渡さずに作っても g++ と同じ誤りと言わない', file: 'src/engine/check.js',
    from: '    if (!init && !args?.length) {\n      throw this.error(`比べ方がラムダ式の', to: '    if (false) {\n      throw this.error(`比べ方がラムダ式の', test: 'tests/compile-errors.test.js' },
  { name: 'ラムダ式の比べ方：引数の合わないラムダ式を止めない', file: 'src/engine/check.js',
    from: '      if (!ft || ft.params.length !== 2 || !ft.params.every(param) ||', to: '      if (!ft || ft.params.length !== 2 || false ||', test: 'tests/compile-errors.test.js' },
  // イテレーター（ADR-038。台帳 XR-048）
  { name: 'イテレーター：vector の容量を libstdc++ と同じに増やさない（足りない分だけ）', file: 'src/engine/iterators.js',
    from: '    c.cap = Math.max(v.length + Math.max(v.length, newLen - v.length), newLen);', to: '    c.cap = newLen;', test: 'tests/oracle.test.js' },
  { name: 'イテレーター：erase・insert で動いた位置より後ろのイテレーターを使えるままにする', file: 'src/engine/iterators.js',
    from: 'h.realloc || i >= h.from)) return h;', to: 'h.realloc)) return h;', test: 'tests/ub.test.js' },
  { name: 'イテレーター：end() の位置の vector のイテレーターの要素を使わせる', file: 'src/engine/iterators.js',
    from: "  if (i === n) {\n    throw new CRuntimeError('out-of-bounds', 'end() の位置のイテレーターが指す要素", to: "  if (false) {\n    throw new CRuntimeError('out-of-bounds', 'end() の位置のイテレーターが指す要素", test: 'tests/ub.test.js' },
  { name: 'イテレーター：erase で消した map・set の要素のイテレーターを止めない', file: 'src/engine/iterators.js',
    from: "  if (i < 0) {\n    throw new CRuntimeError('dangling'", to: "  if (false) {\n    throw new CRuntimeError('dangling'", test: 'tests/ub.test.js' },
  { name: 'イテレーター：別々のコンテナのイテレーターを比べても止めない', file: 'src/engine/iterators.js',
    from: '  if (a.base !== b.base) {', to: '  if (false) {', test: 'tests/ub.test.js' },
  { name: 'イテレーター：並んでいない範囲の lower_bound を止めない', file: 'src/engine/interpreter.js',
    from: '      if (pred(at(i))) { if (seenFalse) throw notPartitioned(); } else seenFalse = true;', to: '      if (pred(at(i))) { if (false) throw notPartitioned(); } else seenFalse = true;', test: 'tests/ub.test.js' },
  { name: 'イテレーター：vector の要素を指すとき、要素でなく箱の全体へ矢印を引く', file: 'src/engine/memory.js',
    from: '      return { target: obj, key: i, path: path + `[${i}]` };', to: '      return { target: obj, key: null, path: path + `[${i}]` };', test: 'tests/adr-examples.test.js' },
  { name: 'イテレーター：名前で書いた型を g++ の typedef の書き方にしない', file: 'src/engine/check.js',
    from: '  if (isIter(t) && t.named) return iterTypedefQuoted(t);', to: '', test: 'tests/compile-errors.test.js' },
  { name: 'イテレーター：auto で受けても名前で書いた型のままにする', file: 'src/engine/check.js',
    from: ' : isIter(t) ? iterType(t.cont, t.isConst) : decay(t);', to: ' : decay(t);', test: 'tests/compile-errors.test.js' },
  { name: 'イテレーター：swap の前に取った vector のイテレーターを「まだ」と言わない', file: 'src/engine/iterators.js',
    from: '  if (h.swap) throw swapUnsupported(loc);', to: '', test: 'tests/adr-examples.test.js' },
  { name: 'イテレーター：インタープリター単体の JSON にイテレーターの形を書かない', file: 'src/lib/to-json.js',
    from: "    if (it) return { type: 'iterator',", to: "    if (false) return { type: 'iterator',", test: 'tests/library.test.js' },
  // 自分のクラスの範囲 for・クラスの中のクラス・auto の戻り値（ADR-039。台帳 XR-048）
  { name: '範囲 for：最初の回の前にも ++__begin を呼ぶ', file: 'src/engine/interpreter.js',
    from: '    if (i > 0) (yield rv(node.rangeInc, lenv, rt, d, cd));', to: '    (yield rv(node.rangeInc, lenv, rt, d, cd));', test: 'tests/oracle.test.js' },
  { name: '範囲 for：コンパイラが作る式（__begin != __end など）を式の評価に記録する', file: 'src/engine/interpreter.js',
    from: '    if (this.muted || node.noRecord) return null;', to: '    if (this.muted) return null;', test: 'tests/adr-examples.test.js' },
  { name: '範囲 for：ふつうの関数の begin(r)・end(r) を「まだ」と言わない', file: 'src/engine/check.js',
    from: "    if (!elem && isStruct(rt) && this.globals.get('begin')?.kind === 'func' && this.globals.get('end')?.kind === 'func') {", to: '    if (false) {', test: 'tests/check.test.js' },
  { name: 'クラスの中のクラス：外のクラスの private を使わせない', file: 'src/engine/check.js',
    from: '    for (let here = this.fn?.owner ?? null; here; here = here.enclosing) {', to: '    for (let here = this.fn?.owner ?? null; here; here = null) {', test: 'tests/adr-examples.test.js' },
  { name: 'クラスの中のクラス：クラスの中の enum を「まだ」と言わない', file: 'src/engine/parse.js',
    from: "          throw ctx.unsupported('クラスの中の enum', fd.from, 'enums inside a class');\n        }\n        // クラスの中のクラス", to: '        }\n        // クラスの中のクラス', test: 'tests/check.test.js' },
  { name: 'auto の戻り値：本体より前の呼び出しを止めない', file: 'src/engine/check.js',
    from: ' || node.deducing || (at?.range && node.range && at.range[0] < node.range[0])) {', to: ' || node.deducing) {', test: 'tests/compile-errors.test.js' },
  { name: 'const の参照を返す関数の結果に代入させる', file: 'src/engine/check.js',
    from: '; if (ret.isConst) e.refConst = true; return ret.to; }', to: '; return ret.to; }', test: 'tests/compile-errors.test.js' },
  { name: 'C++ のポインタと整数の変換を C の文面で言う', file: 'src/engine/check.js',
    from: "    const cppEn = this.ast.lang !== 'cpp' ? null", to: '    const cppEn = true ? null', test: 'tests/compile-errors.test.js' },
  { name: 'void の関数の結果を値に使ったとき、g++ の文面で言わない', file: 'src/engine/check.js',
    from: '    if (isVoid(decay(e.ctype ?? this.expr(e))) && !isVoid(to)) {', to: '    if (false) {', test: 'tests/compile-errors.test.js' },
  // unordered_map・unordered_set（ADR-040。台帳 XR-049 の残り）
  { name: 'unordered：空のバケツの要素を、つながりの先頭でなく終わりに入れる', file: 'src/engine/hashtable.js',
    from: '  return i < 0 ? 0 : i;', to: '  return i < 0 ? items.length : i;', test: 'tests/hashtable.test.js' },
  { name: 'unordered：はじめのバケツの数を 11 個分からにしない', file: 'src/engine/hashtable.js',
    from: '  const minBkts = Math.max(nElt + ins, st.next ? 0 : 11);', to: '  const minBkts = nElt + ins;', test: 'tests/hashtable.test.js' },
  { name: 'unordered：string のハッシュの種を 0 にする', file: 'src/engine/hashtable.js',
    from: 'export function hashBytes(bytes, seed = 0xc70f6907n) {', to: 'export function hashBytes(bytes, seed = 0n) {', test: 'tests/hashtable.test.js' },
  { name: 'unordered：0.0 と -0.0 のハッシュを同じにしない', file: 'src/engine/hashtable.js',
    from: '    if (x === 0) return 0n;', to: '', test: 'tests/hashtable.test.js' },
  { name: 'unordered：s = { … } の前に、足りないバケツの数を増やさない', file: 'src/engine/hashtable.js',
    from: '  if (st.n < count) htRehash(holder, items, keyOf, t, count);', to: '', test: 'tests/hashtable.test.js' },
  { name: 'unordered：rehash で、要素の数 + 1 より少ないバケツの数を許す', file: 'src/engine/hashtable.js',
    from: '  const want = nextBkt(st, Math.max(items.length + 1, n));', to: '  const want = nextBkt(st, n);', test: 'tests/hashtable.test.js' },
  { name: 'unordered：写すときにバケツの数を写さない', file: 'src/engine/memory.js',
    from: '    if (v.__ht) copyHt(arr, v);', to: '', test: 'tests/oracle.test.js' },
  { name: 'unordered：s = { … } を本物の手順でなく、作って写す形にする', file: 'src/engine/check.js',
    from: " && (e.right.mapInit ?? e.right.vecInit)?.kind === 'list') e.hashListAssign = true;", to: " && false) e.hashListAssign = true;", test: 'tests/oracle.test.js' },
  { name: 'unordered：再ハッシュのあとの前のイテレーターを使わせる', file: 'src/engine/iterators.js',
    from: '  if ((it.rehashes ?? 0) !== htRehashes(it.cont)) {', to: '  if (false) {', test: 'tests/ub.test.js' },
  { name: 'unordered：イテレーターの -- を通す', file: 'src/engine/check.js',
    from: "        if (isIter(t) && t.forward && e.operator === '--') {", to: '        if (false) {', test: 'tests/compile-errors.test.js' },
  { name: 'unordered：prev でイテレーターを後ろへ動かすのを止めない', file: 'src/engine/interpreter.js',
    from: '    if (t.forward && k < 0) {', to: '    if (false) {', test: 'tests/ub.test.js' },
  { name: 'unordered：at の例外の what() を map::at にする', file: 'src/engine/interpreter.js',
    from: "mt.unordered ? 'unordered_map::at' : 'map::at'", to: "'map::at'", test: 'tests/oracle.test.js' },
  { name: 'unordered：std::hash のない pair を、g++ と同じ誤りでなく「まだ」と言う', file: 'src/engine/check.js',
    from: '    if (plain && (isStruct(k) || isVector(k))) {', to: '    if (false) {', test: 'tests/compile-errors.test.js' },
  { name: 'map の要素の pair を g++ の文面で const なしに書く', file: 'src/engine/check.js',
    from: "  if (isPair(t)) return `std::pair<${t.mapPair ? 'const ' : ''}${gppTypeName(", to: "  if (isPair(t)) return `std::pair<${gppTypeName(", test: 'tests/compile-errors.test.js' },

  // size_t・<stdint.h> の型（ADR-041）
  { name: 'size_t：C の <stdio.h> で size_t を使えなくする', file: 'src/engine/std-typedefs.js',
    from: "  'stdio.h': S, 'stdlib.h': S,", to: "  'stdlib.h': S,", test: 'tests/std-typedefs.test.js' },
  { name: 'size_t：C++ の <iostream> だけで int32_t を使えなくする', file: 'src/engine/std-typedefs.js',
    from: '  iostream: SPI, string: SPI,', to: '  iostream: SP, string: SPI,', test: 'tests/std-typedefs.test.js' },
  { name: 'size_t：std::int32_t を <cstdint> のほかでも使わせる', file: 'src/engine/std-typedefs.js',
    from: 'const CPP_STD_DEFAULT = SP;', to: 'const CPP_STD_DEFAULT = [...SP, ...STDINT];', test: 'tests/std-typedefs.test.js' },
  { name: 'size_t：int_fast32_t を（glibc の long でなく）int にする', file: 'src/engine/std-typedefs.js',
    from: "[`int_fast${w}_t`, w === 8 ? T.schar : T.long]", to: "[`int_fast${w}_t`, w === 8 ? T.schar : SIGNED[w]]", test: 'tests/std-typedefs.test.js' },
  { name: 'size_t：size_t を符号付きの long にする', file: 'src/engine/std-typedefs.js',
    from: "  ['size_t', T.ulong], ['ptrdiff_t', T.long],", to: "  ['size_t', T.long], ['ptrdiff_t', T.long],", test: 'tests/std-typedefs.test.js' },
  { name: 'size_t：INT64_MIN を 1 大きくする', file: 'src/engine/std-typedefs.js',
    from: "const L_MIN = '(-9223372036854775807L - 1)'", to: "const L_MIN = '(-9223372036854775807L)'", test: 'tests/oracle.test.js' },
  { name: 'size_t：ヘッダーのない size_t を（gcc の unknown type name でなく）組み込みの型の語と読む', file: 'src/engine/parse.js',
    from: '          if (!PRIMITIVE_WORDS.has(v)) {', to: '          if (!PRIMITIVE_WORDS.has(v) && ctx.typedefs.has(v)) {', test: 'tests/compile-errors.test.js' },
  { name: 'size_t：string::npos の値を size_t の最大より 1 小さくする', file: 'src/engine/parse.js',
    from: '{ value: 18446744073709551615n, raw:', to: '{ value: 18446744073709551614n, raw:', test: 'tests/oracle.test.js' },

  // multiset（ADR-042）
  { name: 'multiset：同じ値を、同じ値の前に入れる', file: 'src/engine/interpreter.js',
    from: '  while (lo < hi) { const mid = (lo + hi) >> 1; if (!lt(x, v[mid])) lo = mid + 1; else hi = mid; }\n  return lo;', to: '  while (lo < hi) { const mid = (lo + hi) >> 1; if (lt(v[mid], x)) lo = mid + 1; else hi = mid; }\n  return lo;', test: 'tests/ub.test.js' },
  { name: 'multiset：自分で書いた比べ方で、同じ値なら左へ進む', file: 'src/engine/interpreter.js',
    from: '      while (n) { y = n; n = lt(k, at(n)) ? n.left : n.right; }', to: '      while (n) { y = n; n = !lt(at(n), k) ? n.left : n.right; }', test: 'tests/adr-examples.test.js' },
  { name: 'multiset：erase(x) で同じ値を 1 つだけ消す', file: 'src/engine/interpreter.js',
    from: '        if (name === \'erase\' && hi > lo) { v.splice(lo, hi - lo); spliceIds(v, lo, hi - lo); noteHeapWrite(); }', to: '        if (name === \'erase\' && hi > lo) { v.splice(lo, 1); spliceIds(v, lo, 1); noteHeapWrite(); }', test: 'tests/oracle.test.js' },
  { name: 'multiset：count を、あれば 1 にする', file: 'src/engine/interpreter.js',
    from: '        return BigInt(hi - lo);', to: '        return BigInt(Math.min(hi - lo, 1));', test: 'tests/oracle.test.js' },
  { name: 'multiset：insert で印を足さない（イテレーターが別の要素を指す）', file: 'src/engine/interpreter.js',
    from: '        v.splice(i, 0, x);\n        spliceIds(v, i, 0, 1);', to: '        v.splice(i, 0, x);', test: 'tests/adr-examples.test.js' },
  { name: 'multiset：erase(it) で印を外さない', file: 'src/engine/interpreter.js',
    from: '  spliceIds(items, k, 1);   // multiset（ADR-042）', to: '', test: 'tests/ub.test.js' },
  { name: 'multiset：イテレーターを印でなく値で見分ける', file: 'src/engine/iterators.js',
    from: '  if (isCppMap(cont) || !cont.__ids) return itemsOf(cont);', to: '  return itemsOf(cont);', test: 'tests/ub.test.js' },
  { name: 'multiset：記録の写しに印を写さない', file: 'src/engine/iterators.js',
    from: '  if (src.__ids) setIds(dst, src.__ids.map(x => clone(x)));', to: '', test: 'tests/line-state.test.js' },
  { name: 'multiset：set と multiset を同じ型と見る', file: 'src/engine/types.js',
    from: ' && (a.cmp ?? null) === (b.cmp ?? null) && !!a.multi === !!b.multi && ', to: ' && (a.cmp ?? null) === (b.cmp ?? null) && ', test: 'tests/compile-errors.test.js' },

  // deque（ADR-043）
  { name: 'deque：push_front で先頭の動かない番号を戻さない（前の参照が別の要素を指す）', file: 'src/engine/interpreter.js',
    from: '      dqShift(v, -1);\n      v.unshift(x);', to: '      v.unshift(x);', test: 'tests/adr-examples.test.js' },
  { name: 'deque：pop_front で先頭の動かない番号を進めない', file: 'src/engine/interpreter.js',
    from: '      dqShift(v, 1);\n      {\n        const x = v.shift();', to: '      {\n        const x = v.shift();', test: 'tests/ub.test.js' },
  { name: 'deque：要素の場所を、先頭の動かない番号を引かずに探す', file: 'src/engine/memory.js',
    from: '    const lo = obj.__c?.lo ?? 0;   // deque の先頭の動かない番号（ADR-043。iterators.js の dqLo）', to: '    const lo = 0;', test: 'tests/adr-examples.test.js' },
  { name: 'deque：矢印の先を、先頭の動かない番号を引かずに求める', file: 'src/engine/memory.js',
    from: '      const lo = obj.__c?.lo ?? 0;   // deque の先頭の動かない番号（ADR-043）', to: '      const lo = 0;', test: 'tests/adr-examples.test.js' },
  { name: 'deque：イテレーターの番号を、先頭の動かない番号を引かずに求める', file: 'src/engine/iterators.js',
    from: '  return { i: p.offset / Math.max(p.to.size, 1) - dqLo(b), n: b.length };', to: '  return { i: p.offset / Math.max(p.to.size, 1), n: b.length };', test: 'tests/ub.test.js' },
  { name: 'deque：push_front のあとも前のイテレーターを使えるままにする', file: 'src/engine/interpreter.js',
    from: "      dqInvalidate(v, -Infinity, Infinity, node.emplace ? 'emplace_front' : 'push_front');\n", to: '', test: 'tests/ub.test.js' },
  { name: 'deque：pop_front ですべてのイテレーターを使えなくする', file: 'src/engine/interpreter.js',
    from: "      dqInvalidate(v, dqLo(v), dqLo(v) + 1, 'pop_front');", to: "      dqInvalidate(v, -Infinity, Infinity, 'pop_front');", test: 'tests/ub.test.js' },
  { name: 'deque：erase で先頭の側を詰めない（いつも後ろの側を詰める）', file: 'src/engine/interpreter.js',
    from: "  if (k === 1 ? i < (n >> 1) : i <= Math.floor((n - k) / 2)) { dqShift(v, k); return 'front'; }", to: '', test: 'tests/ub.test.js' },
  { name: 'deque：insert で先頭の側に足さない（いつも後ろの側に足す）', file: 'src/engine/interpreter.js',
    from: '    if (i === 0 || (i !== v.length && i < Math.floor(v.length / 2))) dqShift(v, -n);', to: '', test: 'tests/line-state.test.js' },
  { name: 'deque：deque と vector を同じ型と見る', file: 'src/engine/types.js',
    from: ' && !!a.multi === !!b.multi && !!a.deque === !!b.deque;', to: ' && !!a.multi === !!b.multi;', test: 'tests/compile-errors.test.js' },
  { name: 'deque：vector の push_front に、deque を使う説明を付けない', file: 'src/engine/check.js',
    from: "    } else if (['push_front', 'pop_front', 'emplace_front'].includes(name)) {", to: '    } else if (false) {', test: 'tests/unsupported-names.test.js' },
  { name: 'deque：イテレーターの範囲から vector・deque を作れない', file: 'src/engine/check.js',
    from: '        return { kind: \'range\', first: args[0], last: args[1] };\n', to: '', test: 'tests/oracle.test.js' },

  // map の pair・構造体のキー（ADR-044）
  { name: 'map のキー：pair を first だけで比べる', file: 'src/engine/interpreter.js',
    from: '    for (const k of ks) { const c = keyCompare(a.fields[k], b.fields[k]); if (c !== 0) return c; }', to: '    for (const k of ks.slice(0, 1)) { const c = keyCompare(a.fields[k], b.fields[k]); if (c !== 0) return c; }', test: 'tests/oracle.test.js' },
  { name: 'map のキー：m[k] で lower_bound のあとのもう 1 度の比べを省く', file: 'src/engine/interpreter.js',
    from: '  let n = o.lower(k);\n  if (n === null || lt(k, o.at(n))) {', to: '  let n = o.lower(k);\n  if (n === null) {', test: 'tests/adr-examples.test.js' },
  { name: 'map のキー：end() を手がかりに足すとき、いちばん右の要素と比べる近道を省く', file: 'src/engine/interpreter.js',
    from: '      if (m.items.length > 0 && lt(at(rightmost(tree)), k)) return { x: false, p: rightmost(tree) };\n', to: '', test: 'tests/line-state.test.js' },
  { name: 'map のキー：{ } で作るとき、同じキーを 2 つとも入れる', file: 'src/engine/interpreter.js',
    from: '      if (r.eq) continue;   // 同じキーは最初のものが残る\n', to: '      if (false) continue;\n', test: 'tests/oracle.test.js' },
  { name: 'map のキー：erase(it) で木から外さない', file: 'src/engine/interpreter.js',
    from: '        const tree = mapTree(m);\n        eraseAndRebalance(tree, inorder(tree)[k]);\n', to: '        const tree = mapTree(m);\n', test: 'tests/oracle.test.js' },
  { name: 'map のキー：写すときに木の形を写さない（比べる回数が変わる）', file: 'src/engine/memory.js',
    from: '  if (v.items.__rb) attachTree(m.items, cloneTree(v.items.__rb, m.items));   // 構造体のキーの map：木の形も写す（ADR-044）\n', to: '', test: 'tests/line-state.test.js' },
  { name: 'map のキー：find で、見つからないとき end() でなく lower_bound を返す', file: 'src/engine/interpreter.js',
    from: "    case 'find': { const j = o.lower(k); return iterOf(j === null || lt(k, o.at(j)) ? null : j); }", to: "    case 'find': { const j = o.lower(k); return iterOf(j); }", test: 'tests/ub.test.js' },
  { name: 'map のキー：比べ方のフレームにライブラリの印を付けない（gdb と止まる所が違う）', file: 'src/engine/interpreter.js',
    from: "movePtr(a, 0, info.owner), 'library')   // a.operator<(b)", to: 'movePtr(a, 0, info.owner))   // a.operator<(b)', test: 'tests/line-state.test.js' },
  { name: 'map のキー：lezer に m[{1, 2}] の { } をそのまま見せる（文が構文エラーになる）', file: 'src/engine/parse.js',
    from: "    for (const b of braces) out[b] = src[b] === '{' ? '(' : ')';\n", to: '', test: 'tests/oracle.test.js' },
  { name: 'map のキー：比べ方の型を書いた map<K, V, Cmp> を「まだ」と言わない', file: 'src/engine/parse.js',
    from: "      if (args.length > 2) throw err('map の 3 つ目の型引数（比べ方の型）', 'the comparison type of std::map', true);\n", to: '', test: 'tests/check.test.js' },

  // 関数を渡すアルゴリズムと <numeric>（ADR-045）
  { name: '関数を渡すアルゴリズム：find_if_not を find_if と同じ向きで探す', file: 'src/engine/interpreter.js',
    from: '      const want = name !== \'find_if_not\' && name !== \'all_of\';', to: '      const want = name !== \'all_of\';', test: 'tests/oracle.test.js' },
  { name: '関数を渡すアルゴリズム：remove_if で動かした元の string を空にしない', file: 'src/engine/interpreter.js',
    from: '      if (m !== v) lv.set(m);\n', to: '', test: 'tests/adr-examples.test.js' },
  { name: '関数を渡すアルゴリズム：remove_if で、最初に消す要素の 1 つ後ろから詰める', file: 'src/engine/interpreter.js',
    from: '      let r = k;\n', to: '      let r = k + 1;\n', test: 'tests/oracle.test.js' },
  { name: '関数を渡すアルゴリズム：unique の戻り値を 1 つ手前にする', file: 'src/engine/interpreter.js',
    from: '      return result(dst + 1);', to: '      return result(dst);', test: 'tests/oracle.test.js' },
  { name: '関数を渡すアルゴリズム：accumulate で、足した結果を最初の値の型に戻さない', file: 'src/engine/interpreter.js',
    from: '        acc = node.sumType ? convert(s, node.sumType, T0, loc) : s;', to: '        acc = s;', test: 'tests/adr-examples.test.js' },
  { name: '関数を渡すアルゴリズム：accumulate の関数の結果を、次の呼び出しに渡さない', file: 'src/engine/interpreter.js',
    from: '        for (let i = from; i < to; i++) store(box, T0, convert((yield call([{ ptr: box, t: T0 }, { ptr: ptrAt(base, i, et), t: et }])), info.ret, T0, loc), loc);', to: '        for (let i = from; i < to; i++) yield call([{ ptr: box, t: T0 }, { ptr: ptrAt(base, i, et), t: et }]);', test: 'tests/oracle.test.js' },
  { name: '関数を渡すアルゴリズム：関数オブジェクトを写さずに呼ぶ（元のフィールドが変わる）', file: 'src/engine/interpreter.js',
    from: '  const f = info?.kind === \'functor\' ? copyValue(fv) : fv;', to: '  const f = fv;', test: 'tests/oracle.test.js' },
  { name: '関数を渡すアルゴリズム：渡したラムダ式のフレームにライブラリの印を付けない', file: 'src/engine/interpreter.js',
    from: '    case \'closure\': return yield callClosure(fv, argv, rt, d, cd, loc, null, \'library\');', to: '    case \'closure\': return yield callClosure(fv, argv, rt, d, cd, loc, null);', test: 'tests/line-state.test.js' },
  { name: '関数を渡すアルゴリズム：iota で値を増やさない', file: 'src/engine/interpreter.js',
    from: '        else { const pt = promote(vt); v = convert(arith(\'+\', convert(v, vt, pt), pt.size === 8 ? 1n : 1, pt, loc), pt, vt, loc); }', to: '        else { void 0; }', test: 'tests/oracle.test.js' },
  { name: '関数を渡すアルゴリズム：重なる範囲の copy を止めない', file: 'src/engine/interpreter.js',
    from: '      if (name === \'copy\' && o.base === base && o.from >= from && o.from < to) {', to: '      if (false) {', test: 'tests/ub.test.js' },
  { name: '関数を渡すアルゴリズム：lcm の結果のあふれを止めない', file: 'src/engine/interpreter.js',
    from: '      if (r > max) throw new CRuntimeError(\'overflow\', `lcm の結果', to: '      if (false) throw new CRuntimeError(\'overflow\', `lcm の結果', test: 'tests/ub.test.js' },
  { name: '関数を渡すアルゴリズム：const の範囲を書き換えるアルゴリズムを止めない', file: 'src/engine/check.js',
    from: '    if (writes) this.algoWritable(e, name, args[0], tx, elem);', to: '', test: 'tests/compile-errors.test.js' },
  { name: '関数を渡すアルゴリズム：for_each の戻り値を使っても「まだ」と言わない', file: 'src/engine/check.js',
    from: '        if (!this.discarded(e)) throw this.unsupportedError(\'for_each の戻り値', to: '        if (false) throw this.unsupportedError(\'for_each の戻り値', test: 'tests/check.test.js' },

  // スマートポインタと std::move（ADR-046）
  { name: 'スマートポインタ：shared_ptr を手放しても持ち主の数を減らさない', file: 'src/engine/interpreter.js',
    from: "  if (c.owner === 'shared') {\n    c.useCount--;", to: "  if (c.owner === 'shared') {\n    c.useCount -= 0;", test: 'tests/adr-examples.test.js' },
  { name: 'スマートポインタ：shared_ptr を写しても持ち主の数を増やさない', file: 'src/engine/interpreter.js',
    from: '  if (node.smartCopy) { v.base.__c.useCount++; noteHeapWrite(); }', to: '  if (node.smartCopy) { noteHeapWrite(); }', test: 'tests/adr-examples.test.js' },
  { name: 'スマートポインタ：move で移しても元を空にしない', file: 'src/engine/interpreter.js',
    from: '  if (isSmart(t)) { store(p, t, null, a.loc); noteHeapWrite(); return v; }', to: '  if (isSmart(t)) { noteHeapWrite(); return v; }', test: 'tests/adr-examples.test.js' },
  { name: 'スマートポインタ：同じ領域を 2 つ目のスマートポインタに持たせても止めない', file: 'src/engine/interpreter.js',
    from: '  if (b.__c.owner) {\n    throw new CRuntimeError(\'double-free\', `ほかのスマートポインタ', to: '  if (false) {\n    throw new CRuntimeError(\'double-free\', `ほかのスマートポインタ', test: 'tests/ub.test.js' },
  { name: 'スマートポインタ：スマートポインタが持つ領域の delete を止めない', file: 'src/engine/interpreter.js',
    from: '  if (b.__c.owner) {   // p.get() を delete', to: '  if (false) {   // p.get() を delete', test: 'tests/ub.test.js' },
  { name: 'スマートポインタ：return p; のあと、関数の終わりに p の先も解放する', file: 'src/engine/interpreter.js',
    from: '    if (sc.bindings?.has(name)) { if (e) e.elided = true; return; }', to: '    if (sc.bindings?.has(name)) return;', test: 'tests/oracle.test.js' },
  { name: 'スマートポインタ：vector の pop_back で要素の先を解放しない', file: 'src/engine/interpreter.js',
    from: '      if (ed) yield destroyDetached(x, vt.of, rt, d, cd);   // ADR-046・ADR-047', to: '', test: 'tests/oracle.test.js' },
  { name: 'スマートポインタ：クラスのフィールドのスマートポインタを、デストラクタで手放さない', file: 'src/engine/interpreter.js',
    from: "    if (ownsDtor(f.type)) { yield releaseValue(locate(", to: "    if (false) { yield releaseValue(locate(", test: 'tests/adr-examples.test.js' },
  { name: 'スマートポインタ：代入で前に指していた先を手放さない', file: 'src/engine/interpreter.js',
    from: '          if (old !== v) yield releaseSmart(old, lt, rt, d, callDepth, null, node.loc);', to: '', test: 'tests/oracle.test.js' },
  { name: 'スマートポインタ：使い捨ての make_unique を文の終わりに手放さない', file: 'src/engine/interpreter.js',
    from: "  if (node.smartTemp) { (rt.temps ??= []).push(", to: "  if (false) { (rt.temps ??= []).push(", test: 'tests/oracle.test.js' },
  { name: 'スマートポインタ：unique_ptr を写しても止めない', file: 'src/engine/check.js',
    from: "    if (from.smart === 'unique' && lvalue) {", to: '    if (false) {', test: 'tests/compile-errors.test.js' },
  { name: 'スマートポインタ：範囲 for の値で受け取った shared_ptr の写しを、回の終わりに手放さない', file: 'src/engine/interpreter.js',
    from: "      else if (!parts && ownsDtor(vt)) yield releaseValue(", to: "      else if (false) yield releaseValue(", test: 'tests/oracle.test.js' },
  { name: 'スマートポインタ：gdb との比較で、スコープを抜けたスマートポインタの最後の値を記録しない', file: 'tests/tools/state-changes.js',
    from: "    if (seen && prev.has(key) && Object.keys(seen).some(", to: "    if (false && Object.keys(seen).some(", test: 'tests/line-state.test.js' },

  // スレッド（ADR-048）
  { name: 'スレッド：join で相手の時計を受け取らない（join のあとの読み出しをデータ競合と言う）', file: 'src/engine/threads.js',
    from: "    this.race.acquire(this.cur, th);\n  }\n\n  /** t.detach()", to: "  }\n\n  /** t.detach()", test: 'tests/race.test.js' },
  { name: 'スレッド：mutex を取ったときに時計を受け取らない（守った読み書きをデータ競合と言う）', file: 'src/engine/threads.js',
    from: "      yield* this.#block(`lock ${m.name} (held by ${m.owner.name})`, loc, () => { m.waiters = m.waiters.filter(x => x !== me); });\n    }\n    this.race.acquire(me, m);", to: "      yield* this.#block(`lock ${m.name} (held by ${m.owner.name})`, loc, () => { m.waiters = m.waiters.filter(x => x !== me); });\n    }", test: 'tests/race.test.js' },
  { name: 'スレッド：atomic の操作を同期として扱わない', file: 'src/engine/threads.js',
    from: "  atomic(o) {\n    this.race.acquire(this.cur, o);\n    this.race.release(this.cur, o);", to: "  atomic(o) {", test: 'tests/threads.test.js' },
  { name: 'スレッド：持っている mutex をもう一度 lock しても止めない', file: 'src/engine/threads.js',
    from: "    if (m.owner === me) {\n      throw new CRuntimeError('other', `${me.name} が、自分で lock している mutex ${m.name} を、もう一度", to: "    if (false) {\n      throw new CRuntimeError('other', `${me.name} が、自分で lock している mutex ${m.name} を、もう一度", test: 'tests/threads.test.js' },
  { name: 'スレッド：unlock で、待っているスレッドに渡さない（デッドロックと言う）', file: 'src/engine/threads.js',
    from: "    const next = m.waiters.shift();\n    m.owner = next ?? null;\n    if (next) this.#wake(next);", to: "    m.owner = null;", test: 'tests/threads.test.js' },
  { name: 'スレッド：join も detach もしない thread が壊れても止めない', file: 'src/engine/interpreter.js',
    from: "    if (v?.th) throw terminateError(box.syncVar, v.th, box.loc);", to: '', test: 'tests/adr-examples.test.js' },
  { name: 'スレッド：動いている thread への代入を止めない', file: 'src/engine/interpreter.js',
    from: "        if (old?.th) throw terminateError(exprLabel(node.left), old.th, node.loc, true);", to: '', test: 'tests/threads.test.js' },
  { name: 'スレッド：detach したスレッドが途中で止まったことを知らせない', file: 'src/engine/c-debugger.js',
    from: "    noteDetached(recorder, rt, noticeLang);", to: '', test: 'tests/adr-examples.test.js' },

  { name: 'スレッド：値で渡す引数を 1 つずらす（gdb とスレッドごとに比べて見つける）', file: 'src/engine/interpreter.js',
    from: "    if (!isRef(p)) { vals.push(cv); continue; }", to: "    if (!isRef(p)) { vals.push(typeof cv === 'number' ? cv + 1 : cv); continue; }", test: 'tests/line-state.test.js' },

  // スレッドの段階 2（ADR-048 の追記）
  { name: 'スレッド段階 2：notify_one が、待ち始めた順でなく最後に待ったスレッドを起こす（★7）', file: 'src/engine/threads.js',
    from: "    const list = all ? cv.waiters.splice(0) : cv.waiters.splice(0, 1);", to: "    const list = all ? cv.waiters.splice(0) : cv.waiters.splice(-1, 1);", test: 'tests/threads.test.js' },
  { name: 'スレッド段階 2：wait から起きても mutex を取り直さない', file: 'src/engine/threads.js',
    from: "    yield* this.#block(`${this.mx === 'std::mutex' ? 'notify' : 'signal'} ${cv.name}`, loc, () => { cv.waiters = cv.waiters.filter(x => x !== me); cv.onChange?.(); });\n    yield* this.lock(m, loc);", to: "    yield* this.#block(`${this.mx === 'std::mutex' ? 'notify' : 'signal'} ${cv.name}`, loc, () => { cv.waiters = cv.waiters.filter(x => x !== me); cv.onChange?.(); });", test: 'tests/oracle.test.js' },
  { name: 'スレッド段階 2：get で結果を入れたスレッドの時計を受け取らない（get のあとの読み出しをデータ競合と言う）', file: 'src/engine/threads.js',
    from: "    this.race.acquire(this.cur, s);\n  }\n\n  /** 共有の状態 s に結果が入った", to: "  }\n\n  /** 共有の状態 s に結果が入った", test: 'tests/threads.test.js' },
  { name: 'スレッド段階 2：scoped_lock が 2 つ目からの mutex の空きを確かめない', file: 'src/engine/threads.js',
    from: "      const busy = ms.find(m => m.owner !== null);", to: "      const busy = ms.slice(0, 1).find(m => m.owner !== null);", test: 'tests/threads.test.js' },
  { name: 'スレッド段階 2：lock していない unique_lock での wait を止めない', file: 'src/engine/interpreter.js',
    from: "    if (!lk.owns || m.owner !== rt.threads.cur) {", to: "    if (false) {", test: 'tests/threads.test.js' },
  { name: 'スレッド段階 2：future の寿命の終わりで async のタスクを待たない', file: 'src/engine/interpreter.js',
    from: "  if (s.task && s.views.size === 1) yield* rt.threads.join(s.task, loc);", to: '', test: 'tests/threads.test.js' },
  { name: 'スレッド段階 2：launch::deferred もスレッドで動かす（★9）', file: 'src/engine/interpreter.js',
    from: "  if (info.policy === 'deferred') s.deferred = run;", to: "  if (false) s.deferred = run;", test: 'tests/threads.test.js' },
  { name: 'スレッド段階 2：async のタスクの例外を get で投げ直さず、そのまま止める', file: 'src/engine/interpreter.js',
    from: "      s.exc = { value: e.value, type: e.type };   // タスクの中の例外は、get で投げ直す", to: "      throw e;", test: 'tests/adr-examples.test.js' },
  { name: 'スレッド段階 2：gdb とスレッドごとに比べるとき、ライブラリの中で投げられた例外を catch catch で捕まえない', file: 'tests/tools/trace_states.py',
    from: "    if SRC.endswith('.cpp'):   # C には例外がない（段階 3）\n        gdb.execute('catch catch', to_string=True)", to: "    if False:\n        gdb.execute('catch catch', to_string=True)", test: 'tests/line-state.test.js' },
  { name: 'スレッド段階 3 ★14：detach したスレッドの pthread_join を止めない', file: 'src/engine/interpreter.js',
    from: "      if (th.detached) throw pthreadUB(", to: "      if (false) throw pthreadUB(", test: 'tests/threads.test.js' },
  { name: 'スレッド段階 3：自分で持っている mutex の pthread_mutex_trylock を EBUSY にせず、未定義動作として止める', file: 'src/engine/interpreter.js',
    from: "      if (m.owner === threads.cur) return 16;", to: '', test: 'tests/threads.test.js' },
  { name: 'スレッド段階 3：関数の中の初期化しない pthread_mutex_t を、初期化しないまま使えてしまう', file: 'src/engine/interpreter.js',
    from: "    case 'mutex': v = makeMutex(name); if (decl.pthreadUninit) v.m.uninit = true; break;", to: "    case 'mutex': v = makeMutex(name); break;", test: 'tests/threads.test.js' },
  { name: 'スレッド段階 3：lock していない mutex での pthread_cond_wait を止めない', file: 'src/engine/interpreter.js',
    from: "      if (m.owner !== threads.cur) {\n        throw new CRuntimeError('other', `${threads.cur.name} が lock していない mutex", to: "      if (false) {\n        throw new CRuntimeError('other', `${threads.cur.name} が lock していない mutex", test: 'tests/threads.test.js' },
  { name: 'スレッド段階 3 ★11：join しないまま途中で止まったスレッドを知らせない', file: 'src/engine/c-debugger.js',
    from: "  const cut = rt.threads.unfinished().filter(th => !th.detached);", to: '  const cut = [];', test: 'tests/threads.test.js' },
  { name: 'スレッド段階 3 ★13：ふつうの int への atomic_fetch_add を、ふつうの読み書きとしてデータ競合に数える', file: 'src/engine/interpreter.js',
    from: "  if (!isAtomic(to)) raceWatch = null;", to: '', test: 'tests/threads.test.js' },
  { name: 'スレッド段階 3：数から作ったポインタを (intptr_t) で数に戻せない', file: 'src/engine/interpreter.js',
    from: "    if (isIntPtr(v)) return wrapInt(v.offset, to);", to: '', test: 'tests/adr-examples.test.js' },
  { name: 'スレッド段階 3：pthread_create が、スレッドを動かしたあとで pthread_t に書く（作ったスレッドが読むとデータ競合になる）', file: 'src/engine/interpreter.js',
    from: "      v.th = th;\n      th.view = v;", to: "      v.th = th;\n      th.view = v;\n      store(tp, T.pthread, v, loc);", test: 'tests/threads.test.js' },
  { name: 'スレッド段階 3 ★12：#define _DEFAULT_SOURCE のない usleep を通す', file: 'src/engine/check.js',
    from: "    if (e.name === 'usleep' && !this.ast.posixFeatures) {", to: "    if (false) {", test: 'tests/check.test.js' },
  { name: 'スレッド段階 3：gdb と比べるとき、まだ作っていない pthread_t（?）を比べてしまう', file: 'tests/tools/state-changes.js',
    from: "    for (const k of Object.keys(vars)) if (isSync(vars[k]) || /^pthread_(t|mutex_t|cond_t)\\b/.test(frame.varTypes?.[k] ?? '')) delete vars[k];", to: "    for (const k of Object.keys(vars)) if (isSync(vars[k])) delete vars[k];", test: 'tests/line-state.test.js' },

  // ラベルと goto（ADR-049）
  { name: 'goto：ラベルを持つブロックで続けず、外へ返す（飛べない）', file: 'src/engine/interpreter.js',
    from: "            if (r instanceof GotoSignal && node.labelIndex?.has(r.label)) {", to: "            if (false) {", test: 'tests/adr-examples.test.js' },
  { name: 'goto：後ろへ飛ぶとき、ラベルより後に作ったオブジェクトを壊さない', file: 'src/engine/interpreter.js',
    from: "    yield runDtors(env, rt, d, cd);\n    env.dtors = keep;", to: "    env.dtors = keep.concat(env.dtors);", test: 'tests/oracle.test.js' },
  { name: 'goto：前へ飛んで宣言を飛び越えた変数を作らない（C）', file: 'src/engine/interpreter.js',
    from: "    for (const decl of s.declarations) if (decl.id && decl.syncArgs === undefined && !decl.bindNames) declareVar(env, decl.id.name, decl.ctype, rt, 'uninit');", to: '', test: 'tests/goto.test.js' },
  { name: 'goto：C++ で初期化を飛び越える goto を止めない', file: 'src/engine/check.js',
    from: "      if (this.ast.lang === 'cpp' && info.index > at.i) {", to: "      if (false) {", test: 'tests/compile-errors.test.js' },
  { name: 'goto：外から、goto を含まないブロックの中へ飛ぶのを「まだ」と言わない', file: 'src/engine/check.js',
    from: "      if (!at) throw this.unsupportedError(", to: "      if (false) throw this.unsupportedError(", test: 'tests/check.test.js' },
  { name: 'goto：同じ名前のラベルを止めない', file: 'src/engine/check.js',
    from: "        if (this.labels.has(n.label.name)) throw", to: "        if (false) throw", test: 'tests/compile-errors.test.js' },
  { name: 'goto：使わないラベルの注意を出さない', file: 'src/engine/notices.js',
    from: "        if (!l.used) this.add(", to: "        if (false) this.add(", test: 'tests/notices.test.js' },
  { name: 'goto：最後が goto の関数を「値を返さずに終わる」と言う', file: 'src/engine/notices.js',
    from: "      case 'ReturnStatement': case 'GotoStatement': return false;", to: "      case 'ReturnStatement': return false;", test: 'tests/goto.test.js' },
  { name: 'goto：ラベルのすぐ後の宣言を読み直さない（lezer の誤りのまま）', file: 'src/engine/parse.js',
    from: "    if (a.name !== 'LabeledStatement') continue;", to: "    if (true) continue;", test: 'tests/goto.test.js' },
  { name: 'goto：structure.js がブロックの中のラベルのすぐ後の宣言を誤りとする', file: 'src/engine/structure.js',
    from: "    if (tk.t === 'id' && this.isOp(':', 1) && !STMT_WORDS.has(tk.v) && !this.declStart()) { this.next(); this.next(); return; }\n", to: '', test: 'tests/goto.test.js' },

  // vector が領域を取り直したあとの古いイテレーター・ポインタ・参照（ADR-050。台帳 XR-062）
  { name: '古いポインタ：領域を取り直したあとの要素へのポインタ・参照を使わせる', file: 'src/engine/memory.js',
    from: '  const h = staleRegion(p);\n  if (!h) return;', to: '  return;\n  const h = staleRegion(p);', test: 'tests/ub.test.js' },
  { name: '古いポインタ：p + 1・p->x に領域の番号を引き継がない', file: 'src/engine/memory.js',
    from: '  if (p.region) q.region = p.region;', to: '  q.region = regionCount(p.base);', test: 'tests/ub.test.js' },
  { name: '古いポインタ：代入の右辺で取り直した v[i] を止めてしまう', file: 'src/engine/interpreter.js',
    from: '  if (!(node.vecIndex || node.vectorMethod)) return (q) => q;', to: '  return (q) => q;', test: 'tests/adr-examples.test.js' },
  { name: '古いイテレーター：前の時点の図にも、あとで起きる取り直しを見せてしまう', file: 'src/engine/interpreter.js',
    from: '  if (c.hist) c.histCount = c.hist.length;', to: '', test: 'tests/adr-examples.test.js' },
  { name: '古いイテレーター：使えなくなっても矢印を引く', file: 'src/lang/c.js',
    from: '  if (it.invalid) return { text: INVALID, ptr: null };', to: '  if (it.invalid) return { text: INVALID, ptr: v };', test: 'tests/adr-examples.test.js' },
  { name: '古いポインタ：使えなくなったポインタ・参照の矢印を引く', file: 'src/lang/c.js',
    from: '      if (!isPtr(v) || staleRegion(v)) return null;', to: '      if (!isPtr(v)) return null;', test: 'tests/adr-examples.test.js' },
  // 範囲を調べるアルゴリズムの値の型の誤り（ADR-038）
  { name: 'find・upper_bound の値の型の誤り：g++ の文面の型の並びを入れ替えない', file: 'src/engine/check.js',
    from: "name === 'upper_bound' || name === 'binary_search' ? `${v} and ${el}` : `${el} and ${v}`", to: "`${el} and ${v}`", test: 'tests/compile-errors.test.js' },

  // デストラクタを書いたクラスの vector・deque（ADR-047）
  { name: 'vector の要素：領域を取り直しても古い要素を壊さない', file: 'src/engine/interpreter.js',
    from: '      if (re && ed) yield relocateOld(old, vt.of, rt, d, cd);   // 新しい要素を作ってから、古い要素を壊す（ADR-047）\n      return undefined;', to: '      return undefined;', test: 'tests/adr-examples.test.js' },
  { name: 'vector の要素：erase で、元の最後の要素でなく消した要素を壊す', file: 'src/engine/interpreter.js',
    from: '    for (let x = n - k; x < n; x++) yield destroyDetached(x >= j ? movedRest(orig[x], t) : orig[x], t, rt, d, cd);', to: '    for (let x = i; x < j; x++) yield destroyDetached(orig[x], t, rt, d, cd);', test: 'tests/oracle.test.js' },
  { name: 'vector の要素：deque の erase で先頭の側を詰めても、後ろの端を壊す', file: 'src/engine/interpreter.js',
    from: '    const front = vt.deque ? dequeErase(v, i, j) === \'front\' : false;', to: '    const front = vt.deque ? (dequeErase(v, i, j), false) : false;', test: 'tests/oracle.test.js' },
  { name: 'vector の要素：resize(n, x) の一時的な写しを壊さない', file: 'src/engine/interpreter.js',
    from: '      else if (given && n > len && !vt.deque) yield destroyDetached(copyValue(fill), vt.of, rt, d, cd);', to: '', test: 'tests/oracle.test.js' },
  { name: 'vector の要素：途中への insert(it, x) の一時的な写しを壊さない', file: 'src/engine/interpreter.js',
    from: '      yield destroyDetached(fillForm ? copyValue(x) : movedRest(x, vt.of), vt.of, rt, d, cd);', to: '', test: 'tests/oracle.test.js' },
  { name: 'vector の要素：vector<C> v(n) で引数のないコンストラクタを呼ばない', file: 'src/engine/interpreter.js',
    from: '      if (vi.elemCtor) {   // vector<C> v(n)', to: '      if (false) {   // vector<C> v(n)', test: 'tests/adr-examples.test.js' },
  { name: 'vector の要素：値で受け取る範囲 for の変数を、回の終わりに壊さない', file: 'src/engine/interpreter.js',
    from: '      if (!parts && isStruct(vt) && classDtor(vt)) yield destroy(', to: '      if (false) yield destroy(', test: 'tests/adr-examples.test.js' },
  { name: 'vector の要素：写す代入で、余った後ろの要素を壊さない', file: 'src/engine/interpreter.js',
    from: '    for (let i = xlen; i < dst.length; i++) yield destroyDetached(dst[i], t.of, rt, d, cd);', to: '', test: 'tests/oracle.test.js' },
  { name: 'vector の要素：移す代入で、前の要素を壊さない', file: 'src/engine/interpreter.js',
    from: '  if (isVector(t)) { if (ownsDtor(t)) yield releaseValue(dst, t, rt, d, cd); return; }', to: '  if (isVector(t)) return;', test: 'tests/oracle.test.js' },
  { name: 'vector の要素：return r; でそのまま返すローカルの vector の要素も壊す', file: 'src/engine/interpreter.js',
    from: '      else if (node.nrvo && ownsDtor(fn.returnType)) elideSmart(env, node.argument.name);', to: '', test: 'tests/oracle.test.js' },
  { name: 'vector の要素：関数が返した使い捨ての vector を文の終わりに壊さない', file: 'src/engine/interpreter.js',
    from: '    if (isVector(box.__c.ctype)) { yield releaseValue(box, box.__c.ctype, rt, d, cd); continue; }', to: '    if (isVector(box.__c.ctype)) continue;', test: 'tests/oracle.test.js' },
  { name: 'vector の要素：queue・stack の pop で要素を壊さない', file: 'src/engine/interpreter.js',
    from: '      if (A !== \'priority_queue\' && (classDtor(t.of) || ownsDtor(t.of))) yield destroyDetached(x, t.of, rt, d, cd);', to: '', test: 'tests/oracle.test.js' },
  { name: 'vector の要素：map の値のデストラクタを止めない', file: 'src/engine/check.js',
    from: '    const c = bad(t);\n    if (!c) return;', to: '    const c = bad(t);\n    if (true) return;', test: 'tests/check.test.js' },
  { name: 'vector の要素：gdb との比較で、ライブラリの中から呼んだ関数から戻った所で止まる', file: 'tests/tools/state-changes.js',
    from: '![\'library\', \'implicit\'].includes(', to: '![\'library\'].includes(', test: 'tests/line-state.test.js' },
  { name: 'vector の要素：gdb との比較で、デストラクタを呼ぶ値の変数の最後の値を記録しない', file: 'tests/tools/state-changes.js',
    from: 'return !!t && (classDtor(t) || ownsDtor(t)); })();', to: 'return false; })();', test: 'tests/line-state.test.js' },

  // C の可変長引数（ADR-031。台帳 XR-052）
  { name: '可変長引数：渡した数より多く va_arg で読んでも止めない', file: 'src/engine/interpreter.js',
    from: '      if (i >= box.length) {', to: '      if (false) {', test: 'tests/ub.test.js' },
  { name: '可変長引数：va_arg の型が渡した値の型と違っても止めない', file: 'src/engine/interpreter.js',
    from: '  if (sameType(have, want)) return true;', to: '  return true;', test: 'tests/ub.test.js' },
  { name: '可変長引数：符号だけが違う整数を、値が入らなくても読ませる', file: 'src/engine/interpreter.js',
    from: '    return n >= 0n && n <= max;', to: '    return true;', test: 'tests/ub.test.js' },
  { name: '可変長引数：va_end を忘れて return しても止めない', file: 'src/engine/interpreter.js',
    from: '  if (!open?.size) return;', to: '  return;', test: 'tests/ub.test.js' },
  { name: '可変長引数：va_end の後の va_list を使えるままにする', file: 'src/engine/interpreter.js',
    from: '      v.set(UNINIT);\n      mark(v, false);', to: '      mark(v, false);', test: 'tests/adr-examples.test.js' },
  { name: '可変長引数：固定の引数の関数の中の va_start を止めない', file: 'src/engine/check.js',
    from: "      if (!this.fn?.variadic) throw", to: "      if (false) throw", test: 'tests/compile-errors.test.js' },
  { name: '可変長引数：va_arg(ap, char) を止めない（gcc は警告し、実行すると止める）', file: 'src/engine/check.js',
    from: '    if (VA_PROMOTED.has(t.kind)) {', to: '    if (false) {', test: 'tests/check.test.js' },
  { name: '可変長引数：lezer に va_arg の型を見せる（宣言の初期化子の va_arg が構文エラーになる）', file: 'src/engine/parse.js',
    from: "  const masked = maskTrueFalse(maskVaArgTypes(lang === 'c' ? maskCppKeywords(source, STDBOOL_INCLUDE.test(source) ? null : BOOL_WORDS) : maskSubscriptBraces(source)));", to: "  const masked = maskTrueFalse(lang === 'c' ? maskCppKeywords(source, STDBOOL_INCLUDE.test(source) ? null : BOOL_WORDS) : maskSubscriptBraces(source));", test: 'tests/oracle.test.js' },
  // 台帳 XR-070：本物では動くのに止めていた書き方
  { name: 'XR-070：C の bool・true・false を、<stdbool.h> がなくても言語の語として読む（typedef int bool; が構文エラーになる）', file: 'src/engine/parse.js',
    from: 'maskCppKeywords(source, STDBOOL_INCLUDE.test(source) ? null : BOOL_WORDS)', to: 'maskCppKeywords(source)', test: 'tests/oracle.test.js' },
  { name: 'XR-070：型 名前{a, b, c} の中身を伏せて読み直さない（vector<int> v{1, 2, 3}; が構文エラーになる）', file: 'src/engine/parse.js',
    from: "const braced = lang === 'cpp' ? maskSizedCasts(maskBraceInits(consts)) : consts;", to: "const braced = lang === 'cpp' ? maskSizedCasts(consts) : consts;", test: 'tests/oracle.test.js' },
  { name: 'XR-070：unsigned( ) の型の語を伏せて読み直さない（int y = unsigned(3); が構文エラーになる）', file: 'src/engine/parse.js',
    from: "const braced = lang === 'cpp' ? maskSizedCasts(maskBraceInits(consts)) : consts;", to: "const braced = lang === 'cpp' ? maskBraceInits(consts) : consts;", test: 'tests/oracle.test.js' },
  { name: 'XR-070：i < int(n) をテンプレートと読む', file: 'src/engine/parse.js',
    from: ' && !TEMPLATES.has(tk.v) && this.closesAngle(1)) {', to: ' && !TEMPLATES.has(tk.v)) {', test: 'tests/oracle.test.js' },
  { name: 'XR-070：範囲 for の参照で、代入するだけでも要素を読む（値を入れていない配列に入れるループが止まる）', file: 'src/engine/interpreter.js',
    from: 'return { shown: locate(p, elem, node.left.loc).get(), bound:', to: 'return { shown: load(p, elem, node.left.loc), bound:', test: 'tests/oracle.test.js' },
  { name: 'XR-070：自分で書いた operator<<(ostream &, const vector<int> &) を探さない', file: 'src/engine/check.js',
    from: "      if (!printable && (free?.kind === 'func' &&", to: '      if (false && (false &&', test: 'tests/oracle.test.js' },
  { name: 'XR-070：合う operator<< がないのに、vector を cout に書けるとする', file: 'src/engine/check.js',
    from: '    if (!pick && types.some(isCls) && this.conversionOperands(e, op, operands, types)) return null;', to: '    if (!pick && this.conversionOperands(e, op, operands, types)) return null;', test: 'tests/compile-errors.test.js' },
  { name: 'XR-070：%.*s で、精度より先の文字まで読む（終わりの \\0 のない配列で止まる）', file: 'src/engine/builtins.js',
    from: 'const codes = readCString(v, loc, prec ?? Infinity);', to: 'const codes = readCString(v, loc).slice(0, prec ?? Infinity);', test: 'tests/oracle.test.js' },
  { name: 'XR-070：%.*s で、精度が配列より長くても範囲の外を読まない', file: 'src/engine/builtins.js',
    from: 'const codes = readCString(v, loc, prec ?? Infinity);', to: 'const codes = readCString(v, loc, Math.min(prec ?? Infinity, 2));', test: 'tests/ub.test.js' },
  { name: 'XR-070：型と同じ名前の局所変数で、型の名前を隠さない（node node = &s; のあとの node->v が構文エラーになる）', file: 'src/engine/parse.js',
    from: '      if (!global && !r.owner && !isFunc(r.type)) this.hideType(r.name);', to: '', test: 'tests/oracle.test.js' },
  { name: 'XR-070：型と同じ名前の引数で、型の名前を隠さない', file: 'src/engine/parse.js',
    from: 'this.block(bodyNode, d.params.map(p => p.name).filter(Boolean))', to: 'this.block(bodyNode)', test: 'tests/oracle.test.js' },
  { name: 'XR-070：型と同じ名前の変数があっても、文の形を gcc の順で読む（変数を型と読んで構文エラーにする）', file: 'src/engine/structure.js',
    from: '    if (this.shadowed) throw new Bail();', to: '', test: 'tests/oracle.test.js' },
  { name: 'XR-070：添字の引数の多い呼び出しを、関数の中の関数の定義と読んだまま（構文エラーになる）', file: 'src/engine/parse.js',
    from: '    st = nestedCall = errNode.parent.parent;', to: '', test: 'tests/oracle.test.js' },
  { name: 'HAR-044：thread・async に渡した関数へのポインタから、関数の定義を引かない（エンジンの誤りで落ちる）', file: 'src/engine/interpreter.js',
    from: 'else target = { fn: rt.functions.get(fnTarget(v, c.loc).key) };', to: 'else target = { fn: fnTarget(v, c.loc) };', test: 'tests/oracle.test.js' },
  // ADR-053：まだ対応していない名前と構文（台帳 XR-074）
  { name: 'ADR-053：標準ライブラリの型を、書き間違いと同じに知らせる', file: 'src/engine/parse.js',
    from: "    if (lib?.error) throw lib.error;\n    return `型 ${name} が見つかりません", to: "    return `型 ${name} が見つかりません", test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：つづりの誤った std:: の名前も「まだ」と言う（表を引かない）', file: 'src/engine/check.js',
    from: '    if (!headers) return null;\n    const what', to: '    if (!headers) return { error: this.existsButLater(name, e, name) };\n    const what', test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：ヘッダーを含めていない名前も「まだ」と言う', file: 'src/engine/check.js',
    from: "    if (headers.some(h => this.ast.includes.includes(h))) return { error", to: "    if (headers) return { error", test: 'tests/compile-errors.test.js' },
  { name: 'ADR-053：本物にないメンバー関数（v.psuh_back）も「まだ」と言う', file: 'src/engine/check.js',
    from: "    if (hasStdMember(cls, name)) return", to: "    if (cls) return", test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：文に展開するマクロを、; の忘れと知らせる', file: 'src/engine/parse.js',
    from: " ?? macroStatementError(source, lang, e) ?? e;", to: " ?? e;", test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：マクロを展開しても同じ誤りなのに、マクロのせいにする', file: 'src/engine/parse.js',
    from: "    if (same(last, error)) return null;\n", to: "", test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：止まった行より後ろの、まだの構文を先に知らせる', file: 'src/engine/later-syntax.js',
    from: "    if (loc.line > error.line) return null;\n", to: "", test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：次の行の構文のせいにして、; の忘れを隠す', file: 'src/engine/later-syntax.js',
    from: "> lineOf(toks[j - 1].from).line ? j : j + 1;", to: "> lineOf(toks[j - 1].from).line ? j + 1 : j + 1;", test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：まだ使えないヘッダーより、後ろの構文エラーを先に知らせる', file: 'src/engine/parse.js',
    from: "unknownHeaderBefore(source, lang, e, lineOf) ?? ", to: "", test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：引数の名前が、外の const の定数を隠さない', file: 'src/engine/parse.js',
    from: "        if (d.name === 'Identifier') ctx.constInts.delete(text(ctx, d));", to: "", test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：const の定数を、ブロックの外でも使わせる', file: 'src/engine/parse.js',
    from: "      ctx.constInts = constInts;\n", to: "", test: 'tests/oracle.test.js' },
  { name: 'ADR-053：constexpr に、動かすまで決まらない値を通す', file: 'src/engine/check.js',
    from: "      const bad = this.notConstant(init);\n      if (bad) throw bad;\n", to: "", test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：const の値が動かすまで決まらないことを、constexpr に伝えない', file: 'src/engine/check.js',
    from: "(b.isConst && !this.nonConstant.has(b))", to: "b.isConst", test: 'tests/unsupported-names.test.js' },
  { name: 'ADR-053：配列の大きさに使った定数に「使われていません」の注意を出す', file: 'src/engine/notices.js',
    from: "      if (info.constUsed) continue;", to: "", test: 'tests/notices.test.js' },
  { name: 'ADR-053：0b101 を 8 進数として読む', file: 'src/engine/parse.js',
    from: 'BigInt(isBin ? digits : `0o${digits.slice(1)}`)', to: 'BigInt(`0o${digits.slice(2)}`)', test: 'tests/oracle.test.js' },
  { name: 'ADR-053：0x1.8p3 の小数の桁を数えない', file: 'src/engine/parse.js',
    from: ' - 4 * hx[2].length)', to: ')', test: 'tests/oracle.test.js' },
  // ADR-051：assert（台帳 XR-075）
  { name: 'ADR-051：成り立たない assert で止めない', file: 'src/engine/interpreter.js',
    from: 'if (truthy((yield rv(test, env, rt, d, cd)), test.loc)) return undefined;', to: 'yield rv(test, env, rt, d, cd); return undefined;', test: 'tests/assert.test.js' },
  { name: 'ADR-051：NDEBUG があっても assert の条件を評価する', file: 'src/engine/check.js',
    from: "      e.assertOp = { off: true };\n      return (e.ctype = T.void);", to: '', test: 'tests/oracle.test.js' },
  { name: 'ADR-051：#include を忘れた assert を通す', file: 'src/engine/check.js',
    from: "if (e.callee.type === 'Identifier' && e.callee.name === 'assert' && !this.lookup('assert')) return this.assertCall(e);", to: '', test: 'tests/assert.test.js' },
  // ADR-052：<iomanip>・<sstream>（台帳 XR-075）
  { name: 'ADR-052：setw の幅が次の値にも残る（1 回だけにしない）', file: 'src/engine/iostream.js',
    from: '  f.width = 0;   // 幅は 1 回だけ', to: '', test: 'tests/iomanip.test.js' },
  { name: 'ADR-052：setw の幅を使わない', file: 'src/engine/iostream.js',
    from: "if (m.op === 'setw') f.width = Math.max(0, m.arg);", to: "if (m.op === 'setw') f.width = 0;", test: 'tests/oracle.test.js' },
  { name: 'ADR-052：boolalpha でも、比較の結果を 1・0 と書く', file: 'src/engine/interpreter.js',
    from: 'streamBytes(v, boolResult(node.right) ? T.bool : decay(node.right.ctype), node.loc, s.fmt)', to: 'streamBytes(v, decay(node.right.ctype), node.loc, s.fmt)', test: 'tests/oracle.test.js' },
  { name: 'ADR-052：最後まで読んだ stringstream に、clear() なしで書ける', file: 'src/engine/interpreter.js',
    from: '    if (s.fail || s.eof) return s;   // 最後まで読んだ・失敗した stringstream には書かれない', to: '    // 最後まで読んだ・失敗した stringstream には書かれない', test: 'tests/oracle.test.js' },
  { name: 'ADR-052：読んでいる途中で終わりに着いても eof にしない', file: 'src/engine/interpreter.js',
    from: 'if (rd.hitEnd && !s.eof) { s.eof = true; noteHeapWrite(); }', to: '', test: 'tests/oracle.test.js' },
  { name: 'ADR-052：bool の読み取りで、0・1 のほかの数も失敗にしない', file: 'src/engine/iostream.js',
    from: 'return { ok: n === 0n || n === 1n, value: n === 0n ? 0 : 1 };', to: 'return { ok: true, value: n === 0n ? 0 : 1 };', test: 'tests/oracle.test.js' },
  { name: 'ADR-052：stringstream を写せる（g++ はエラー）', file: 'src/engine/check.js',
    from: 'if (isStream(to) && to.sstream && isStream(decay(e.ctype ?? this.expr(e)))) {', to: 'if (false) {', test: 'tests/compile-errors.test.js' },
  { name: 'ADR-052：stringstream の読む位置の印 ▸ を、いつも先頭に見せる', file: 'src/engine/show.js',
    from: '`${q(v.bytes.slice(0, v.pos))}▸${q(v.bytes.slice(v.pos))}`', to: '`▸${q(v.bytes)}`', test: 'tests/adr-examples.test.js' },
  { name: 'ADR-052：stringstream のフィールドを通す（未初期化の読み取りで止まる）', file: 'src/engine/parse.js',
    from: "if (type.kind === 'stream' && type.sstream) throw ctx.unsupported(", to: "if (false) throw ctx.unsupported(", test: 'tests/check.test.js' },
  { name: 'ADR-052：gdb との比較で stringstream の中身を比べる（libstdc++ の中の作りで、いつも食い違う）', file: 'tests/tools/trace_states.py',
    from: "re.match(r'std::(__cxx11::)?(basic_)?[io]?(string)?stream', str(t.unqualified())):", to: "re.match(r'std::(basic_)?[io]stream', str(t.unqualified())):", test: 'tests/line-state.test.js' },
  { name: '可変長引数：gdb との比較で ... を比べる（gdb にない変数で、いつも食い違う）', file: 'tests/tools/state-changes.js',
    from: "if (k === '...' || frame.varTypes?.[k] === 'va_list') delete vars[k];", to: "if (frame.varTypes?.[k] === 'va_list') delete vars[k];", test: 'tests/line-state.test.js' },
  // C++ の可変長引数（ADR-032）
  { name: 'C++ の可変長引数：nullptr を int のまま ... に渡す（va_arg(ap, const char *) で止まる）', file: 'src/engine/check.js',
    from: '      if (i >= np && !e.callee.builtin && a.isNullptr) a.vaPassType = ptr(T.void);', to: '', test: 'tests/adr-examples.test.js' },
  { name: 'C++ の可変長引数：string を ... に渡しても止めない', file: 'src/engine/check.js',
    from: "      if (i >= np && !e.callee.builtin && !isScalar(decay(isRef(a.ctype) ? a.ctype.to : a.ctype))) {", to: '      if (false) {', test: 'tests/check.test.js' },
  { name: 'C++ の可変長引数：va_list への代入を gcc（C）の文面で知らせる', file: 'src/engine/check.js',
    from: "this.ast.lang === 'cpp' ? 'invalid array assignment' : 'assignment to expression with array type'", to: "'assignment to expression with array type'", test: 'tests/compile-errors.test.js' },
  { name: 'C++ の可変長引数：可変長引数の関数の多重定義を「まだ」と言わない', file: 'src/engine/check.js',
    from: '    if (!same && info.overloads.length && (node.ctype.variadic || info.overloads.some(ov => ov.type.variadic))) {', to: '    if (false) {', test: 'tests/check.test.js' },
  { name: 'C++ の可変長引数：メンバー関数の ... を「まだ」と言わない（引数の数の誤りと言う）', file: 'src/engine/parse.js',
    from: "    if (d.variadic) throw ctx.unsupported('メンバー関数の可変長引数（...）'", to: "    if (false) throw ctx.unsupported('メンバー関数の可変長引数（...）'", test: 'tests/check.test.js' },
  // pair と、式の中の { }・emplace_back（ADR-033）
  { name: 'pair：宣言しただけの pair の first・second を 0 にしない（? になる）', file: 'src/engine/memory.js',
    from: "makeStorage(f.type, type.stdPair ? 'zero' : fill)", to: 'makeStorage(f.type, fill)', test: 'tests/adr-examples.test.js' },
  { name: 'pair：< を「first が小さいか、second が小さい」にする（<utility> の定義と違う）', file: 'src/engine/interpreter.js',
    from: "    || (!leaf('<', b.fields.first, a.fields.first, f.type) && leaf('<', a.fields.second, b.fields.second, s.type));", to: "    || leaf('<', a.fields.second, b.fields.second, s.type);", test: 'tests/adr-examples.test.js' },
  { name: 'pair：型の違う pair へ写すとき、first・second を変換しない（"alice" が string にならない）', file: 'src/engine/interpreter.js',
    from: '  if (isPair(to) && isPair(from) && from !== to) {\n    const out', to: '  if (false) {\n    const out', test: 'tests/adr-examples.test.js' },
  { name: 'pair：return {a, b}; の { } を戻り値の型で作らない（構文の誤りと言う）', file: 'src/engine/check.js',
    from: "          this.braceExpr(s.argument, ret, 'return');   // return {1, 2};（ADR-033）\n", to: '', test: 'tests/adr-examples.test.js' },
  { name: 'pair：型の違う pair の変換の誤りを、g++ の [...] の書き方にしない', file: 'src/engine/check.js',
    from: '        const [df, dt] = pairDiff(from, to);', to: '        const [df, dt] = [gppFull(from), gppFull(to)];', test: 'tests/compile-errors.test.js' },
  { name: 'pair：pair<const string, int> を map の要素の型にしない（for (pair<const string, int> &kv : m) が通らない）', file: 'src/engine/parse.js',
    from: "    const constFirst = name === 'pair' && /^const\\b/.test(", to: "    const constFirst = false && /^const\\b/.test(", test: 'tests/compile-errors.test.js' },
  { name: 'pair：first・second が数・文字列でない pair の比べを「まだ」と言わない', file: 'src/engine/check.js',
    from: '    if (sameType(a, b) && !pairComparable(a)) throw this.unsupportedError(', to: '    if (false) throw this.unsupportedError(', test: 'tests/check.test.js' },
  // queue・stack・priority_queue・set（ADR-034）
  { name: 'queue など：priority_queue の push で push_heap しない（ヒープの配列の順が gdb と違う）', file: 'src/engine/interpreter.js',
    from: "      if (A === 'priority_queue') { const ops = pqOps(); pushHeap(", to: "      if (false) { const ops = pqOps(); pushHeap(", test: 'tests/adr-examples.test.js' },
  { name: 'queue など：greater の比べ方を less と同じにする（小さい順にならない）', file: 'src/engine/interpreter.js',
    from: "  return t.cmp === 'greater' ? (a, b) => lt(b, a) : lt;", to: '  return lt;', test: 'tests/adr-examples.test.js' },
  { name: 'queue など：queue の pop で後ろから消す（stack と同じになる）', file: 'src/engine/interpreter.js',
    from: "      if (A === 'queue') x = v.shift();", to: "      if (A === 'queue') x = v.pop();", test: 'tests/adr-examples.test.js' },
  { name: 'queue など：set に同じ値を 2 回入れる', file: 'src/engine/interpreter.js',
    from: '  if (lo < v.length && !lt(x, v[lo])) return false;\n  v.splice(lo, 0, x);', to: '  v.splice(lo, 0, x);', test: 'tests/adr-examples.test.js' },
  { name: 'queue など：空の queue の pop を止めない', file: 'src/engine/interpreter.js',
    from: "    case 'pop': {\n      if (!v.length) throw empty();", to: "    case 'pop': {\n      if (false) throw empty();", test: 'tests/ub.test.js' },
  { name: 'queue など：(v.begin(), v.end()) から作った priority_queue を make_heap しない', file: 'src/engine/interpreter.js',
    from: "      if (vt.adapter === 'priority_queue') makeHeap(", to: "      if (false) makeHeap(", test: 'tests/line-state.test.js' },
  { name: 'queue など：q[0] を vector の添字として通す', file: 'src/engine/check.js',
    from: '          if (isAdapter(a)) {   // q[0]・s[0]', to: '          if (false) {   // q[0]・s[0]', test: 'tests/compile-errors.test.js' },
  { name: 'queue など：範囲 for の set の要素を const にしない（for (int &x : s) が通る）', file: 'src/engine/check.js',
    from: ' : !!this.readOnly(s.right) || isAdapter(rt));', to: ' : !!this.readOnly(s.right));', test: 'tests/compile-errors.test.js' },
  { name: 'queue など：本物にないメソッドを「まだ」と言う（has no member named と言わない）', file: 'src/engine/check.js',
    from: '      if (real.includes(name)) {\n        const hint', to: '      if (true) {\n        const hint', test: 'tests/compile-errors.test.js' },
  { name: 'queue など：priority_queue の top への代入を止めない（const にしない）', file: 'src/engine/check.js',
    from: "    if (e.type === 'CallExpression' && e.adapterMethod === 'top' && e.callee.object.ctype.adapter === 'priority_queue') {", to: '    if (false) {', test: 'tests/compile-errors.test.js' },
  { name: 'queue など：範囲 for の { … } を「まだ」と言わない（誤りと言う）', file: 'src/engine/check.js',
    from: "    if (s.right.initList) throw this.unsupportedError('範囲 for の { … }", to: "    if (false) throw this.unsupportedError('範囲 for の { … }", test: 'tests/check.test.js' },
  // ずれの直し（ADR-045 例 4・ADR-044 例 4 の追記）
  { name: '比べ方：関数へのポインタの型の引数の間に、gcc（C）の空白 2 つを残す', file: 'src/engine/check.js',
    from: ".replace(/,  /g, ', ').replace(/\\(void\\)/g, '()');", to: ";", test: 'tests/adr-examples.test.js' },
  { name: '比べ方：sort に引数の数が合わない関数を渡したとき、g++ の too few／too many の文面にしない', file: 'src/engine/check.js',
    from: "      : ft.params.length !== 2 ? `too ${ft.params.length > 2 ? 'few' : 'many'} arguments to function`", to: "      : ft.params.length !== 2 ? null", test: 'tests/adr-examples.test.js' },
  { name: '比べ方：set に入れようとした変数の名前を、キーの箱の説明に使わない', file: 'src/engine/interpreter.js',
    from: "  const box = makeStorage(bt, 'zero', rt.alloc.meta(bt, 'stack', name));", to: "  const box = makeStorage(bt, 'zero', rt.alloc.meta(bt, 'stack', null));", test: 'tests/adr-examples.test.js' },
  { name: '比べ方：map の要素の説明に map の名前を付けない', file: 'src/engine/memory.js',
    from: "writing, `${base.__c.name ?? ''}[${i}]`);", to: "writing, `[${i}]`);", test: 'tests/adr-examples.test.js' },
  // インタープリター単体（ADR-028。JavaVisualizer の 12 通りに合わせた）
  ...[
    ['エラーメッセージの既定の言語を日本語にする（決定 3）', 'src/lib/interpreter.js', "lang = 'en' } = {}) {", "lang = 'ja' } = {}) {"],
    ['上限で止まったのを step-limit にしない（internal-error になる）', 'src/lib/interpreter.js', 'if (cause instanceof RangeError && MAX_STEPS_MESSAGE.test(cause.message)) {', 'if (false) {'],
    ['静的な検査の「まだ対応していません」を CompileError にする（Unsupported と分けない。決定 3）', 'src/lib/interpreter.js', "err(e.unsupported ? 'Unsupported' : 'CompileError', e.gcc ?? body, body, e.loc)", "err('CompileError', e.gcc ?? body, body, e.loc)"],
    ['実行中の「まだ対応していません」を未定義動作にする（決定 3）', 'src/lib/interpreter.js', "  if (e.kind === 'unsupported') return 'Unsupported';\n", ''],
    ['捕まえられなかった例外の英語を what() でなく説明の文面にする（決定 4）', 'src/lib/interpreter.js', "(e.kind === 'uncaught' ? e.what ?? null : e.english)", '(e.english)'],
    ['types を env の名前に絞らない（まだ宣言していない変数の型が入る。決定 7）', 'src/lib/interpreter.js', '  for (const s of envs) for (const k of Object.keys(s)) if (table[k] !== undefined && !(k in out)) out[k] = table[k];\n  return out;', '  return table;'],
    ['break・continue の印を値として書く（unknown が出る）', 'src/lib/interpreter.js', '&& !isSignal(ev.value);', ';'],
    ['8 バイトの整数を JSON の数にする（桁が丸められる。決定 5）', 'src/lib/to-json.js', "if (typeof v === 'bigint') return { type: 'int64', value: String(v) };", "if (typeof v === 'bigint') return Number(v);"],
    ['同じ箱の 2 度目を ref にしない（循環で止まらない。決定 5）', 'src/lib/to-json.js', "      if (done.has(id)) return { type: 'ref', id };\n", ''],
    ['heap の箱に alloc を書かない（malloc と new が分からない）', 'src/lib/to-json.js', "    if (c.region === 'heap') head.alloc = c.allocKind ?? 'malloc';\n", ''],
    ['配布物の先頭に、中に含めた部品のライセンスを書かない', 'scripts/build-lib.mjs', "    ...packages.map(p => ` *   ${p.name} (${p.license}) ${p.copyright}`),\n", ''],
    ['Release の後の共通コアのタグの変化を、出していない変更に数えない', 'scripts/lib/unreleased.mjs', "const coreChanged = coreAt(last) !== coreAt('HEAD');", 'const coreChanged = false;'],
  ].map(([name, file, from, to]) => ({ name: `ライブラリ：${name}`, file, from, to, test: 'tests/library.test.js' })),
  // 画面の比べの認めた違いの一覧（HAR-039。JSInterpreter の HAR-005 を写し戻した。台帳 XR-038）
  ...[
    ['認めた違いの後の表示を見ない（認めた違いに別の変化が混ざっても通す）', 'scripts/lib/siblings.mjs', ' && s.before === d.before && s.after === d.after;', ' && s.before === d.before;'],
    ['別の相手（タグ）の一覧も使う', 'scripts/lib/siblings.mjs', '  const entry = accepted?.base === base ? accepted.entries?.[key] : undefined;', '  const entry = accepted?.entries?.[key];'],
    ['理由のない一覧の題材も通す', 'scripts/lib/siblings.mjs', '    return Boolean(entry?.why) && s !== undefined', '    return s !== undefined'],
    ['印の対象にエンジンと一覧を入れない（エンジンを変えても印が古くならない）', 'scripts/harness-stamp.mjs', '  const { repo, paths, also = [] } = TARGETS[name];', '  const { repo, paths } = TARGETS[name]; const also = [];'],
    ['前のタグにあるサンプルも「新しい」に入れる（比べずに通してしまう）', 'scripts/lib/siblings.mjs', '  return { both: now.filter(s => had.has(s)), added: now.filter(s => !had.has(s)) };', '  return { both: now.filter(s => had.has(s)), added: now };'],
    ['新しいサンプルのページのエラーを見ない', 'scripts/lib/siblings.mjs', 'export const addedOk = (record) => !record.pageerrors;', 'export const addedOk = (record) => true;'],
    ['前の回の残りの作業ツリーを、作ったプロセスが生きていても片付ける（ほかのセッションが流している最中の作業ツリーを消す。HAR-042）', 'scripts/lib/siblings.mjs', '    return m[1] ? !alive(Number(m[1])) : ageMs(dir) > 3 * 60 * 60 * 1000;', '    return true;'],
    ['起動のときに前の回の残りを片付けない（HAR-042）', 'scripts/check-siblings.mjs', '  const stale = staleSiblingDirs([...listed.keys(), ...inTmp], isAlive, ageMs);', '  const stale = [];'],
    ['--all を受け付けない', 'scripts/lib/siblings.mjs', "    else if (a === '--all') opts.all = true;\n", ''],
  ].map(([name, file, from, to]) => ({ name: `画面の比べ：${name}`, file, from, to, test: 'tests/siblings.test.js' })),
  // ADR-054（台帳 XR-083・XR-085）：本物では動くのに違う答えになる・止まる書き方と、未対応の知らせ方
  { name: "ADR-054：C++ の 条件 ? 文字 : 文字 を int に上げる（cout が数で出す）", file: "src/engine/check.js",
    from: "        if (this.ast.lang === 'cpp' && a === b && isArith(a)) return a;\n", to: "", test: "tests/oracle.test.js" },
  { name: "ADR-054：pow(1, 無限大) を NaN にする", file: "src/engine/builtins.js",
    from: "(a[0] === 1 || (a[0] === -1 && Math.abs(a[1]) === Infinity) ? 1 : Math.pow(a[0], a[1]))", to: "Math.pow(a[0], a[1])", test: "tests/oracle.test.js" },
  { name: "ADR-054：C の ~変数 を lezer に見せかけない（構文エラーになる）", file: "src/engine/lexer.js",
    from: "out += src.slice(last, tk.from) + '!';", to: "out += src.slice(last, tk.from) + '~';", test: "tests/oracle.test.js" },
  { name: "ADR-054：TRUE・FALSE を名前に見せかけない（#define TRUE 1 が止まる）", file: "src/engine/parse.js",
    from: "  if (!/\\b(TRUE|FALSE)\\b/.test(src)) return src;", to: "  return src;", test: "tests/oracle.test.js" },
  { name: "ADR-054：* const * の const を伏せない（const char *const *n が構文エラーになる）", file: "src/engine/parse.js",
    from: "const consts = maskMiddlePointerConst(lezerSrc);", to: "const consts = lezerSrc;", test: "tests/oracle.test.js" },
  { name: "ADR-054：マクロの引数を先に展開しない（D(D(1)) の内側が残る）", file: "src/engine/parse.js",
    from: "const expandedArgs = argList.map(a => this.expand(a, active));", to: "const expandedArgs = argList;", test: "tests/oracle.test.js" },
  { name: "ADR-054：比較の式と読まれた vector<std::string> v {…} を読み直さない", file: "src/engine/parse.js",
    from: "const braced = compared ? maskBraceInits(lezerSrc) : lezerSrc;", to: "const braced = lezerSrc;", test: "tests/oracle.test.js" },
  { name: "ADR-054：型引数の std::string を読まない（p<std::string>(s) が止まる）", file: "src/engine/parse.js",
    from: "if (stdName?.t === 'id' && (stdName.v === 'string' ||", to: "if (false && (stdName.v === 'string' ||", test: "tests/oracle.test.js" },
  { name: "ADR-054：参照の引数の既定値を、値として変換する（std::ostream& o = std::cout が止まる）", file: "src/engine/check.js",
    from: "      if (isRef(ft.params[n + k])) { this.expr(d); d.refBind = this.bindRef(d, ft.params[n + k], d); continue; }\n", to: "", test: "tests/oracle.test.js" },
  { name: "ADR-054：テンプレートの演算子を探さない", file: "src/engine/check.js",
    from: "    if (!pick && free?.kind === 'template') {", to: "    if (false) {", test: "tests/oracle.test.js" },
  { name: "ADR-054：アクセスの指定を名前ごとにする（public の s(int) が private になる）", file: "src/engine/check.js",
    from: "access: flags.access ?? cls.access.get(name) ?? 'public'", to: "access: cls.access.get(name) ?? 'public'", test: "tests/oracle.test.js" },
  { name: "ADR-054：string += 数 を止める", file: "src/engine/check.js",
    from: "if (op === '+' && isStringType(lt) && isArith(rt) && !isCharType(rt)) {", to: "if (false) {", test: "tests/oracle.test.js" },
  { name: "ADR-054：ブロックの中の using namespace std; を式の名前に伝えない", file: "src/engine/parse.js",
    from: "this.using(n); if (ctx.usingStd) ctx.localUsingStd = true; return null;", to: "this.using(n); return null;", test: "tests/oracle.test.js" },
  { name: "ADR-054：ブロックの中の using namespace std; を、ブロックの外でも効かせる", file: "src/engine/parse.js",
    from: "      ctx.usingStd = usingStd;\n      ctx.localUsingStd = localUsingStd;\n", to: "", test: "tests/compile-errors.test.js" },
  { name: "ADR-054：C++ でも、定義の名前のない引数を誤りにする", file: "src/engine/parse.js",
    from: "if (ctx.lang !== 'cpp' && d.params.some(p => !p.name)) {", to: "if (d.params.some(p => !p.name)) {", test: "tests/oracle.test.js" },
  { name: "ADR-054：プロトタイプの既定値を定義に引き継がない", file: "src/engine/check.js",
    from: "if (defined) { keepDefaults(node.params, same.params); same.defined = true;", to: "if (defined) { same.defined = true;", test: "tests/oracle.test.js" },
  { name: "ADR-054：C++ の enum の名前を型にしない（Color c が止まる）", file: "src/engine/parse.js",
    from: "if (ctx.lang === 'cpp' && list && tag && !ctx.typedefs.has(text(ctx, tag))) ctx.typedefs.set(text(ctx, tag), T.int);", to: "", test: "tests/oracle.test.js" },
  { name: "ADR-054：型パラメータ・typedef の名前での型変換 T(2) を読まない", file: "src/engine/parse.js",
    from: "if (this.ctx.lang === 'cpp' && this.at('(') && this.ctx.isTypeName(tk.v) && isArith(this.ctx.typedefs.get(tk.v))) {", to: "if (false) {", test: "tests/oracle.test.js" },
  { name: "ADR-054：引数が std の型でも、std:: のない distance を止める", file: "src/engine/check.js",
    from: "&& !e.callee.usingStd && !stdArg()) throw", to: "&& !e.callee.usingStd) throw", test: "tests/oracle.test.js" },
  { name: "ADR-054：引数が std の型でなくても、std:: のない max を通す", file: "src/engine/check.js",
    from: "      return isIter(u) || isStringType(u) || isVector(u) || isMap(u) || isPair(u) || isSmart(u);", to: "      return true;", test: "tests/compile-errors.test.js" },
  { name: "ADR-054：内側の波かっこの省略をまとめない", file: "src/engine/parse.js",
    from: "      if (init?.initList && (isArray(type) || type?.kind === 'struct')) regroupBraces(ctx, init, type);", to: "", test: "tests/oracle.test.js" },
  { name: "ADR-054：C でも \\\\u0041 を通す（gcc は誤りとする）", file: "src/engine/lexer.js",
    from: " || (lang === 'c' && cp < 0xa0 && ![0x24, 0x40, 0x60].includes(cp))", to: "", test: "tests/compile-errors.test.js" },
  { name: "ADR-054：#ifdef のせいの構文エラーを、書き間違いのように知らせる", file: "src/engine/parse.js",
    from: " ?? conditionalBefore(source, lang, e, lineOf)", to: "", test: "tests/check.test.js" },
  { name: "ADR-054：C の関数の中の関数を、書き間違いのように知らせる", file: "src/engine/parse.js",
    from: "if (ctx.lang === 'c' && fk.some(k => k.name === 'FunctionDeclarator')) throw", to: "if (false) throw", test: "tests/check.test.js" },
  { name: "ADR-054：__builtin_… を、宣言されていない名前として知らせる", file: "src/engine/check.js",
    from: "if (/^__builtin_\\w+$/.test(name)) return", to: "if (false) return", test: "tests/check.test.js" },
  { name: "ADR-054：auto v = {1, 2, 3} を、初期化子がないと知らせる", file: "src/engine/check.js",
    from: "if (d.init?.initList || d.init?.type === 'ArrayExpression') throw", to: "if (false) throw", test: "tests/check.test.js" },
  { name: "ADR-054：new std::runtime_error を、型の名前がないと知らせる", file: "src/engine/parse.js",
    from: "if (exc?.t === 'id' && (EXCEPTIONS[exc.v] || EXC_HEADERS[exc.v])) {", to: "if (false) {", test: "tests/check.test.js" },
  { name: "ADR-054：ASCII でない名前を、使えない文字として知らせる", file: "src/engine/lexer.js",
    from: "if (!op && /^\\p{L}$/u.test(String.fromCodePoint(src.codePointAt(i)))) throw", to: "if (false) throw", test: "tests/check.test.js" },
];

// 表はテストからも読む（壊す場所がソースにあるかを、全体を流す前に確かめる。tests/harness.test.js。HAR-031）
export { MUTATIONS };

// ── 通りごとの印（HAR-036、台帳 XR-034） ──

const STAMP = () => join(stampDir(), 'mutation.json');
const contents = (root, f) => existsSync(join(root, f)) ? readFileSync(join(root, f)) : Buffer.from('\0absent\0');

/**
 * 文書（引継ぎ・マニュアル・ADR）は、文書のテストに読ませる材料として壊すだけなので、中身は鍵に入れない
 * （引継ぎはセッションごとに変わり、文書だけのコミットのたびに流すことになる。文書のテストは commit-gate.py がその場で流す。
 * 壊す場所が残っているかは tests/harness.test.js の HAR-031 のテストが見る）
 */
export const isDoc = (f) => /^(docs\/|manual\/|CLAUDE\.md$|README(\.en)?\.md$)/.test(f);

/** 通りの鍵：壊し方（ファイル・壊す前後・テスト）と、壊すファイル・テストのファイルの中身のハッシュ */
export function mutationKey(m, root = ROOT) {
  const h = createHash('sha256').update(JSON.stringify([m.file, m.from, m.to, m.test])).update('\0');
  for (const f of [m.file, m.test]) if (!isDoc(f)) h.update(f).update('\0').update(contents(root, f)).update('\0');
  return h.digest('hex');
}

/** 通りが、変えたファイルに関わるか（壊すファイル・テストのファイル。表そのものを変えたら、どれも関わる。文書は見ない） */
export function touches(m, files) {
  return files.some(f => !isDoc(f) && (f === m.file || f === m.test || f === 'scripts/mutation-check.mjs'));
}

/** まだ流していない（前に通ってから鍵が変わった）通り。files があれば、それに関わる通りだけ */
export function selectStale(list, keys, { files = null, root = ROOT } = {}) {
  return list.filter(m => (!files || touches(m, files)) && keys[m.name] !== mutationKey(m, root));
}

export function readMutationStamp() {
  try { return JSON.parse(readFileSync(STAMP(), 'utf8')); } catch { return { keys: {} }; }
}

/** 通った通りの鍵を印に足し、見逃した通り（drop）と表にない名前は消す。full なら、全部を流して見逃しがなかった日時も書く */
export function writeMutationStamp(passed, { full = false, drop = [], list = MUTATIONS } = {}) {
  const old = readMutationStamp();
  const names = new Set(list.map(m => m.name));
  const keys = Object.fromEntries(Object.entries({ ...old.keys, ...passed }).filter(([n]) => names.has(n) && !drop.includes(n)));
  const stamp = { name: 'mutation', at: new Date().toISOString(), fullAt: full ? new Date().toISOString() : old.fullAt ?? null, keys };
  mkdirSync(stampDir(), { recursive: true });
  writeFileSync(STAMP(), JSON.stringify(stamp, null, 2));
  return stamp;
}

// ── 一時的な作業ツリーの片付け（HAR-037。JSInterpreter の HAR-004 の呼びかけ、台帳 XR-034） ──

/**
 * 前の回が残した一時的な作業ツリー・ディレクトリ。名前に作ったプロセスの番号を入れ、その番号のプロセスがもういない
 * （または番号のない古い名前の）ものを返す。SIGKILL で止められると exit の片付けが動かず残る
 * @param {string[]} dirs 候補（/tmp の cppv-mutation-* と、git worktree list の作業ツリー）
 * @param {(pid: number) => boolean} alive
 */
export function staleMutationDirs(dirs, alive) {
  return [...new Set(dirs)].filter(dir => {
    const m = basename(dir).match(/^cppv-mutation-(?:(\d+)-)?/);
    return m && !(m[1] && alive(Number(m[1])));
  });
}
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** テストを自分のプロセスグループで動かす（止めるときに、node --test の子のテストのプロセスまで止めるため） */
export function spawnGroup(cmd, args, opts) {
  return spawn(cmd, args, { ...opts, detached: true });
}
/**
 * プロセスグループごと止める。node --test の親だけを止めると、子のテストのプロセスが動き続け、
 * 消した後の作業ツリーに本物の結果（tests/.cache/）を書いてディレクトリを作り直していた（/tmp に 4 つ残っていた）
 */
export function killGroup(p) {
  try { process.kill(-p.pid, 'SIGKILL'); } catch { try { p.kill('SIGKILL'); } catch { /* もう終わった */ } }
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) main();

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--status') {
    // commit-gate.py が使う：変えたファイル（引数）に関わる通りのうち、まだ流していないもの
    const stale = selectStale(MUTATIONS, readMutationStamp().keys ?? {}, { files: args.slice(1) });
    console.log(JSON.stringify({ ok: !stale.length, stale: stale.map(m => m.name) }));
    process.exit(stale.length ? 1 : 0);
  }
  const all = args.includes('--all');
  const deferAlone = args.includes('--defer-alone'), aloneOnly = args.includes('--alone');
  const only = args.filter(a => !['--all', '--defer-alone', '--alone'].includes(a));
  const isAlone = (m) => ALONE_TESTS.includes(m.test);
  const keysAtStart = new Map(MUTATIONS.map(m => [m.name, mutationKey(m)]));   // 確かめる中身（途中で変わった通りは印に書かない。HAR-004）
  const selected = all ? MUTATIONS
    : only.length ? MUTATIONS.filter(m => only.some(o => m.name.includes(o)))
    : selectStale(MUTATIONS, readMutationStamp().keys ?? {});
  const targets = selected.filter(m => deferAlone ? !isAlone(m) : aloneOnly ? isAlone(m) : true);
  if (deferAlone && targets.length < selected.length) console.log(`単独で流すテストを使う ${selected.length - targets.length} 通りは後回し（ほかの確認が終わったら npm run test:alone）`);
  if (!targets.length) {
    console.log(only.length ? '名前に合う通りがない' : `前に通ってから変わった通りはない（${MUTATIONS.length} 通り。全部を流すときは --all）`);
    process.exit(only.length ? 1 : 0);
  }
  if (!all && !only.length) console.log(`前に通ってから変わった ${targets.length} 通り（${MUTATIONS.length} 通りのうち）を流す（全部は --all）`);
  // 並べる数（HAR-034。GoVisualizer の HAR-009 を写した。台帳 XR-022）：作業ツリーを 1 つずつ作り、それぞれで 1 通りずつ流す。
  // 1 つずつ順に流すと時間がかかり、1 回分の作業の待ちのいちばん長い所だった。画面のテストは空いたポートを探し、本物の結果のキャッシュは作業ツリーごとなので、並べてもぶつからない
  const jobs = Math.max(1, Math.min(Number(process.env.CPPV_MUTATION_JOBS) || Math.min(4, cpus().length), targets.length));

  // 一時的な作業ツリー：HEAD に、今の作業中の変更（追跡中・未追跡）を重ねる
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' });
  const overlay = overlayFiles(ROOT);
  const dirs = [];
  // 前の回が SIGKILL で止められて残した作業ツリー・ディレクトリを片付ける（HAR-037）
  const listed = [...git('worktree', 'list', '--porcelain').matchAll(/^worktree (.+)$/gm)].map(m => m[1]);
  const inTmp = readdirSync(tmpdir()).filter(n => n.startsWith('cppv-mutation-')).map(n => join(tmpdir(), n));
  for (const dir of staleMutationDirs([...listed, ...inTmp], isAlive)) {
    try { git('worktree', 'remove', '--force', dir); } catch { rmSync(dir, { recursive: true, force: true }); }
  }
  git('worktree', 'prune');
  process.on('exit', () => {
    for (const p of running) killGroup(p);
    for (const dir of dirs) { try { git('worktree', 'remove', '--force', dir); } catch { rmSync(dir, { recursive: true, force: true }); } }
  });
  // 止められたときも片付ける（止めた後に一時的な作業ツリーが残った。GoVisualizer の HAR-009。HAR-034）
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(130));
  const running = new Set();
  for (let w = 0; w < jobs; w++) {
    const dir = mkdtempSync(join(tmpdir(), `cppv-mutation-${process.pid}-`));
    git('worktree', 'add', '--detach', dir, 'HEAD');
    dirs.push(dir);
    for (const f of overlay.copy) {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      cpSync(join(ROOT, f), join(dir, f));
    }
    for (const f of overlay.remove) rmSync(join(dir, f), { force: true });
    symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
    if (existsSync(join(ROOT, 'tests/.cache'))) cpSync(join(ROOT, 'tests/.cache'), join(dir, 'tests/.cache'), { recursive: true });
  }

  /**
   * テストを流し、通ったか。時間切れは 'timeout'（見つけたことにしない。GoVisualizer の HAR-002）。
   * node --test は SIGTERM を自分で受け止めるので、忙しいと止まらない（40 分以上止まらなかった）。SIGKILL で止める
   */
  function passes(dir, test) {
    return new Promise((res) => {
      const p = spawnGroup('node', ['--test', test], { cwd: dir, stdio: 'ignore' });
      running.add(p);
      const timer = setTimeout(() => killGroup(p), 600_000);
      p.on('close', (code, signal) => { clearTimeout(timer); running.delete(p); res(signal === 'SIGKILL' ? 'timeout' : code === 0); });
    });
  }
  /** 仕事の列を、作業ツリーの数だけ並べて片付ける（作業ツリーごとに 1 つずつ）。単独で流すテストの仕事は、ほかが終わってから 1 つずつ（HAR-043） */
  async function pool(items, testOf, work) {
    const queue = items.filter(x => !ALONE_TESTS.includes(testOf(x)));
    await Promise.all(dirs.map(async (dir) => { while (queue.length) await work(dir, queue.shift()); }));
    for (const x of items.filter(x => ALONE_TESTS.includes(testOf(x)))) await work(dirs[0], x);
  }

  // 壊す前に、使うテストがすべて通ることを確かめる（もともと失敗していたら、見つけたことにならない）
  const broken = [];
  await pool([...new Set(targets.map(m => m.test))], t => t, async (dir, t) => { if (await passes(dir, t) !== true) broken.push(t); });
  if (broken.length) { console.log(`✗ 壊す前から ${broken.join('・')} が失敗している（先に直す）`); process.exit(1); }

  let missed = 0;
  const passed = {}, failed = [];
  await pool(targets, m => m.test, async (dir, m) => {
    const p = join(dir, m.file);
    const orig = m.from === null ? null : readFileSync(p, 'utf8');
    if (orig !== null && orig.split(m.from).length !== 2) {
      console.log(`? ${m.name}：壊す場所が見つからない（${m.file}。ソースが変わったら、ここを直す）`);
      missed++;
      failed.push(m.name);
      return;
    }
    writeFileSync(p, orig === null ? m.to : orig.replace(m.from, m.to));
    const r = await passes(dir, m.test);
    const caught = r === false;
    if (orig === null) rmSync(p); else writeFileSync(p, orig);
    console.log(`${caught ? '✓' : '✗'} ${m.name}${caught ? '' : r === 'timeout' ? `：${m.test} が 10 分で終わらない（時間切れ。テストの書き方を直す）` : `：${m.test} が見逃した`}`);
    if (!caught) { missed++; failed.push(m.name); }
    else if (mutationKey(m) === keysAtStart.get(m.name)) passed[m.name] = keysAtStart.get(m.name);
  });
  console.log(missed ? `\n${targets.length} 通りのうち ${missed} 通りを見逃した（テストを直す）` : `\n${targets.length} 通りすべてを、テストが見つけた（${jobs} つ並べて流した）`);
  // 見つけた通りの鍵を印に書く（コミットの前に、hook がコミットするファイルに関わる通りを照らし合わせる）
  const full = all && targets.length === MUTATIONS.length;   // 後回しにした通りがあれば、全部を流したことにしない
  const changed = targets.filter(m => keysAtStart.get(m.name) !== mutationKey(m)).length;
  writeMutationStamp(passed, { full: full && !missed && !changed, drop: failed });
  console.log(`印を書いた（.harness/mutation.json。${Object.keys(passed).length} 通り${full && !missed && !changed ? '。全部の通りを流した日時も' : ''}）`);
  if (changed) console.log(`確かめている途中で ${changed} 通りのファイルが変わったので、その通りは印に書かない（もう一度流す）`);
  process.exit(missed ? 1 : 0);
}
