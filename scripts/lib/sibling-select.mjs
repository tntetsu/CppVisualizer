/**
 * sibling-select.mjs — 画面を変えたとき、どの言語の画面と比べるかを決める（scripts/check-siblings.mjs。HAR-015）
 *
 * - JS 版はいつも比べる（言語プロファイルの省略できる関数を何も持たない、いちばん基本の道。学期後にマージする先）
 * - Python 版・Java 版は、その言語プロファイルだけが持つ機能（JS 版のプロファイルにない、画面の LanguageProfile・
 *   ValueModel の性質。Java の onHeap・varType など）の名前を、変更した画面のファイルのどこかが使っているときだけ比べる
 *   （その言語でしか通らない道が、変更したファイルの中にある）
 * - web/index.html を変えたら、すべて比べる
 * タグを付ける前の確認（印を書く）は、--all ですべてを比べる。
 */

/** JS のソースから注釈（ブロックの注釈と、行の終わりまでの注釈）を除く。文字列の中までは見ない（名前を探すだけなので、多めに残ってもよい） */
export function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

/** 画面の src/lang/index.js の型の説明（@property）にある名前 */
export function documentedProperties(indexSrc) {
  return new Set([...indexSrc.matchAll(/@property\s+\{[^}]*\}\s+\[?(\w+)\]?/g)].map(m => m[1]));
}

/** 言語プロファイルのソースの、行の頭の性質の名前（`  onHeap: (v) => …`・`  varType(…)`） */
export function profileKeys(src) {
  return new Set([...src.matchAll(/^\s{2,4}(\w+)\s*[:(]/gm)].map(m => m[1]));
}

/** その言語のプロファイルだけが持つ機能：文書にある性質のうち、その言語が持ち、JS 版が持たないもの */
export function distinctiveFeatures(indexSrc, profileSrc, jsProfileSrc) {
  const doc = documentedProperties(indexSrc), js = profileKeys(jsProfileSrc);
  return new Set([...profileKeys(profileSrc)].filter(k => doc.has(k) && !js.has(k)));
}

/**
 * @param {{ path: string, text: string }[]} changed  変更した画面のファイル（パスと、今の中身）
 * @param {Object<string, Set<string>>} features  言語（'py'・'java'）→ その言語だけが持つ機能
 * @returns {{ langs: Set<string>, reasons: string[] }}
 */
export function selectSiblings(changed, features) {
  const langs = new Set(['js']);
  const reasons = ['js：いつも比べる'];
  if (changed.some(f => f.path === 'web/index.html')) {
    for (const l of Object.keys(features)) langs.add(l);
    reasons.push('web/index.html を変えたので、すべて比べる');
    return { langs, reasons };
  }
  for (const [lang, names] of Object.entries(features)) {
    for (const f of changed) {
      const code = stripComments(f.text);   // 型の説明（src/lang/index.js の @property）などの注釈の名前は数えない
      const hit = [...names].find(n => new RegExp(`\\b${n}\\b`).test(code));
      if (hit) { langs.add(lang); reasons.push(`${lang}：${f.path} が ${hit} を使う`); break; }
    }
  }
  return { langs, reasons };
}
