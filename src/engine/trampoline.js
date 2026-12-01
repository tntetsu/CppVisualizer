/**
 * trampoline.js — 評価器の駆動役（トランポリン。ADR-016。GoVisualizer の ADR-005 を写した）
 *
 * 評価器の関数（interpreter.js の evaluate など）はジェネレーター関数で、子の評価を `yield 子のジェネレーター` で駆動役に渡す。
 * 駆動役は、ジェネレーターのスタックを JS の配列で持つので、C の再帰が深くなっても JS のスタックは深くならない
 * （再帰の深さの上限は interpreter.js の MAX_CALL_DEPTH で決める）。
 *
 * 組み込みの側から利用者の関数を呼び戻す所（std::sort の比べ方の関数。stdsort.js から呼ばれる）は、その場で入れ子の
 * 駆動役を回して最後まで動かす（GoVisualizer の ADR-005 の決定 4）
 */

/** ジェネレーターの物か */
export const isGenerator = (v) => v !== null && typeof v === 'object' && typeof v.next === 'function' && typeof v.throw === 'function';

/**
 * ジェネレーター gen を最後まで動かして、戻り値を返す。子のジェネレーターが投げた例外は、親のジェネレーターの中へ投げ直す
 * （親の try・catch・finally が普通の関数の呼び出しと同じに働く）
 * @param {Generator} gen
 */
export function drive(gen) {
  const stack = [gen];
  let val, err, hasErr = false;
  for (;;) {
    const top = stack[stack.length - 1];
    let r;
    try {
      if (hasErr) { hasErr = false; r = top.throw(err); err = undefined; }
      else r = top.next(val);
    } catch (e) {
      stack.pop();
      if (!stack.length) throw e;
      hasErr = true; err = e; val = undefined;
      continue;
    }
    if (r.done) {
      // ジェネレーターを値として返した：呼ぶ所の yield の付け忘れ（return f(…) と書いた）。黙って続けずに止める
      if (isGenerator(r.value)) { hasErr = true; err = new Error('評価器の誤り：yield の付け忘れ（ジェネレーターを値として返した）'); stack.pop(); if (!stack.length) throw err; continue; }
      stack.pop();
      if (!stack.length) return r.value;
      val = r.value;
      continue;
    }
    // ジェネレーターでない物を yield した（yield の付け過ぎ）
    if (!isGenerator(r.value)) { hasErr = true; err = new Error('評価器の誤り：ジェネレーターでない物を yield した'); continue; }
    val = undefined;
    stack.push(r.value);
  }
}
