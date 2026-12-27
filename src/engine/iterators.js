/**
 * iterators.js — C++ のイテレーター（ADR-038）
 *
 * vector・string のイテレーターの値は、ポインタと同じ { __type__: 'CPtr', base, offset, to }（指す箱と位置。画面の矢印になる）に、
 * 取ったときの vector の「出来事の数」gen を足したもの。vector は、イテレーターを使えなくする出来事（領域の取り直し・
 * 途中の位置から後ろの要素の移動）を __c.hist に順に残す。イテレーターを使うときに、取ったあとの出来事を見て、
 * 使えなくなっていれば未定義動作として止める（本物は結果が決まらない。-D_GLIBCXX_DEBUG のライブラリと同じ所で止め、
 * 英語の文面もそれに合わせる）。領域を取り直すかどうかは、libstdc++ と同じ容量の増え方で決める（__c.cap）。
 *
 * map・set のイテレーターの値は { __type__: 'CNodeIter', cont, item }（item は指す要素。map は要素の pair そのもの、
 * set は要素の値。end() は item が END）。要素を消すと、その要素を指すイテレーターは使えなくなる（探しても見つからない）。
 */
import { CRuntimeError } from './errors.js';
import { UNINIT, makePtr, isCppString, isCppMap, noteRegion } from './memory.js';
import { htRehashes } from './hashtable.js';

/** end() を指す map・set のイテレーターの印 */
export const END = Object.freeze({ __type__: 'CEnd' });

// ── vector の容量と出来事 ─────────────────────────────────────────────────────

/** vector の、いまの出来事の数（イテレーターを取ったときに持たせる） */
export function vecGen(v) {
  return v?.__c?.hist?.length ?? 0;
}

/**
 * vector の要素の数を変える前に呼ぶ（push_back・insert・erase・pop_back・clear・resize・代入）。
 * newLen が容量を超えるなら領域を取り直す（libstdc++ の _M_check_len：いまの数 + max(いまの数, 増やす数)）。
 * 取り直さないなら、位置 from から後ろを指すイテレーター（end() を含む）が使えなくなる。why は説明に使う操作の名前。
 * 取り直したら true（古い要素を壊す。ADR-047）
 */
export function vecChange(v, from, newLen, why) {
  const c = v?.__c;
  if (!c) return false;
  if (c.ctype?.deque) { dqChange(c, v, from, newLen, why); return false; }
  if (c.cap === undefined) c.cap = v.length;   // 作ったときの容量は要素の数（{ } ・写し・ふつうの作り方。libstdc++ と同じ）
  const hist = c.hist ?? (c.hist = []);
  if (newLen > c.cap) {
    c.cap = Math.max(v.length + Math.max(v.length, newLen - v.length), newLen);
    hist.push({ realloc: true, why });
    noteRegion(c, { why });   // 要素を指すポインタ・参照も使えなくなる（ADR-050）
    return true;
  }
  hist.push({ from, why });
  return false;
}

/**
 * deque の出来事（ADR-043。-D_GLIBCXX_DEBUG と同じ所でイテレーターを止める）：後ろの要素を消す（pop_back・resize で減らす）と、
 * 消した要素と end() を指すイテレーターだけが使えなくなる。それ以外（要素を足す・clear）は、すべてのイテレーターが使えなくなる
 * （参照は、足すだけなら使えるまま。位置は dqLo からの番号なので同じ要素を指す）
 */
function dqChange(c, v, from, newLen, why) {
  const lo = c.lo ?? 0;
  if (newLen < v.length && from === newLen && newLen > 0) dqInvalidate(v, lo + newLen, Infinity, why);   // 後ろを消す
  else dqInvalidate(v, -Infinity, Infinity, why);
}

/**
 * deque の、動かない番号が [a, b) のイテレーターを使えなくする（a・b が ±Infinity ならすべて。ADR-043）。
 * 先頭・後ろを消すときは消した所だけ、要素を足す・途中を変えるときはすべて（-D_GLIBCXX_DEBUG と同じ）
 */
export function dqInvalidate(v, a, b, why) {
  const c = v?.__c;
  if (!c) return;
  (c.hist ?? (c.hist = [])).push({ dq: true, a, b, why });
}

/** deque の先頭の動かない番号を k だけずらす（push_front は -1、pop_front は +1。ADR-043） */
export function dqShift(v, k) {
  const c = v?.__c;
  if (c) c.lo = (c.lo ?? 0) + k;
}

/** v.reserve(n)：容量より大きければ取り直す（取り直したら true。ADR-047） */
export function vecReserve(v, n, why) {
  const c = v?.__c;
  if (!c) return false;
  if (c.cap === undefined) c.cap = v.length;
  if (n > c.cap) {
    c.cap = n;
    (c.hist ?? (c.hist = [])).push({ realloc: true, why });
    noteRegion(c, { why });
    return true;
  }
  return false;
}

/** vector の容量（capacity()） */
export function vecCapacity(v) {
  return v?.__c?.cap ?? v.length;
}

/**
 * deque の先頭の要素の「動かない番号」（ADR-043）。要素を指すポインタ・イテレーターの位置は、この番号から数える
 * （push_front で 1 つ減り、pop_front で 1 つ増える。本物の deque は先頭に足しても要素を動かさないので、前に取った参照が
 * 同じ要素を指したままになる）。vector・string・配列は 0
 */
export function dqLo(cont) {
  return cont?.__c?.lo ?? 0;
}

/** vector・deque の i 番目（いまの並びの番号）の要素を指すポインタ */
export function elemPtr(cont, i, elemType) {
  return makePtr(cont, (i + dqLo(cont)) * Math.max(elemType.size, 1), elemType);
}

/** vector・string のイテレーターを作る（i 番目の要素を指す。i が要素の数なら end()） */
export function makeIter(cont, i, elemType) {
  if (isCppString(cont)) return { ...makePtr(cont, i, elemType), gen: vecGen(cont) };
  return { ...elemPtr(cont, i, elemType), gen: vecGen(cont) };
}

/** vector・string のイテレーターの、要素の番号と要素の数 */
function position(p) {
  const b = p.base;
  if (isCppString(b)) return { i: p.offset, n: b.bytes.length };
  return { i: p.offset / Math.max(p.to.size, 1) - dqLo(b), n: b.length };
}

/** 位置の言い方（-D_GLIBCXX_DEBUG の文面：start-of-sequence・dereferenceable・past-the-end） */
function stateEn(i, n) {
  if (i === n) return 'past-the-end';
  return i === 0 ? 'dereferenceable (start-of-sequence)' : 'dereferenceable';
}

/**
 * vector・string のイテレーターを使えなくした最初の出来事（使えるなら null）。記録の写しでは、写した時点までの出来事だけを見る
 * （hist の並びは写しどうしで共有している。その時点の数は __c.histCount。ADR-050）
 */
function staleEvent(p) {
  const c = p.base?.__c, hist = c?.hist;
  if (!hist) return null;
  const { i } = position(p);
  const abs = i + dqLo(p.base);   // deque の動かない番号（ADR-043）
  const n = c.histCount ?? hist.length;
  for (let g = p.gen; g < n; g++) {
    const h = hist[g];
    if (h.swap || (h.dq ? h.a <= abs && abs < h.b : h.realloc || i >= h.from)) return h;
  }
  return null;
}

/**
 * vector・string のイテレーターが使えるか確かめる（使えなくなっていたら未定義動作として止める）。
 * verb は英語の文面の動詞（dereference・increment・decrement・compare・advance・subscript）
 */
export function checkIter(p, loc, verb = 'dereference') {
  if (p === UNINIT) throw new CRuntimeError('uninit', '値を入れていないイテレーターを使おうとしました', loc, `attempt to ${verb} a singular iterator.`);
  if (!p || p.gen === undefined) return;
  const h = staleEvent(p);
  if (!h) return;
  if (h.swap) throw swapUnsupported(loc);
  let why;
  if (h.dq) why = h.a === -Infinity ? `${h.why} で deque の要素を足した・動かした` : `${h.why} で指していた要素を消した`;   // deque（ADR-043）
  else why = h.realloc ? `${h.why} で vector の領域を取り直した` : `${h.why} で要素が動いた`;
  throw new CRuntimeError('dangling', `使えなくなったイテレーターを使おうとしました（${why}ので、その前に取ったイテレーターは使えません。もう一度 begin() などで取り直します）`, loc,
    `attempt to ${verb} a singular iterator.`);
}

/** *it・it->x・it[n] の前：使えるか、end() でないか */
export function derefIter(p, loc) {
  checkIter(p, loc);
  const { i, n } = position(p);
  if (i === n) {
    throw new CRuntimeError('out-of-bounds', 'end() の位置のイテレーターが指す要素を使おうとしました（end() は最後の要素の次の位置で、要素はありません）', loc,
      'attempt to dereference a past-the-end iterator.');
  }
  if (i < 0 || i > n) {
    throw new CRuntimeError('out-of-bounds', `範囲の外を指すイテレーターが指す要素を使おうとしました（要素は ${n} 個です）`, loc, 'attempt to dereference a singular iterator.');
  }
  return p;
}

/** it + k・it - k・++it・--it・it[k]：動かした先が begin() から end() の間にあるか（-D_GLIBCXX_DEBUG と同じ所で止める） */
export function advanceIter(p, k, loc, verb = 'advance') {
  checkIter(p, loc, verb === 'subscript' ? 'subscript' : verb);
  const { i, n } = position(p);
  const j = i + k;
  if (verb === 'subscript' ? (j >= 0 && j < n) : (j >= 0 && j <= n)) return;
  if (verb === 'increment') {
    throw new CRuntimeError('out-of-bounds', 'end() の位置のイテレーターを、さらに先に進めようとしました（end() より先はありません）', loc, 'attempt to increment a past-the-end iterator.');
  }
  if (verb === 'decrement') {
    throw new CRuntimeError('out-of-bounds', 'begin() の位置のイテレーターを、さらに前に戻そうとしました（begin() より前はありません）', loc, `attempt to decrement a ${stateEn(i, n)} iterator.`);
  }
  throw new CRuntimeError('out-of-bounds', `イテレーターを ${k} 動かすと、範囲（begin() から end() まで。要素は ${n} 個）の外に出ます`, loc,
    verb === 'subscript'
      ? `attempt to subscript a ${stateEn(i, n)} iterator ${k} step from its current position, which falls outside its dereferenceable range.`
      : `attempt to advance a ${stateEn(i, n)} iterator ${k} steps, which falls outside its valid range.`);
}

/** 2 つのイテレーターを比べる・引き算する前：同じコンテナのものか、使えるか */
export function compareIters(a, b, loc) {
  checkIter(a, loc, 'compare');
  checkIter(b, loc, 'compare');
  if (a.base !== b.base) {
    throw new CRuntimeError('pointer', '別々のコンテナのイテレーターを比べようとしました（同じコンテナの begin()・end() などと比べます）', loc,
      'attempt to compare iterators from different sequences.');
  }
}

// ── map・set のイテレーター ────────────────────────────────────────────────────

/** map・set の要素の並び（map は pair の並び、set は値の並び） */
function itemsOf(cont) {
  return isCppMap(cont) ? cont.items : cont;
}

/**
 * イテレーターが要素を見分ける印の並び（ADR-042）。ふつうは要素そのもの（map の pair・set の値。set の値は同じものが 2 つない）。
 * multiset は同じ値が並ぶので、要素ごとの印の並び（__ids）で見分ける。印の数が要素の数と合わないとき
 * （印を直さずに中身を変えた）は、印を作り直す（前のイテレーターは「使えなくなった」になる。黙って別の要素を指さない）
 */
function idsOf(cont) {
  if (isCppMap(cont) || !cont.__ids) return itemsOf(cont);
  if (cont.__ids.length !== cont.length) setIds(cont, cont.map(() => ({ __type__: 'CNodeId' })));
  return cont.__ids;
}

function setIds(cont, ids) {
  // __c と同じく数え上げに出る（共通コアの写しの共有（ADR-018）が、前の写しと比べるときに印の並びも見るように）
  cont.__ids = ids;
}

/** multiset の要素の並びに、見分ける印を付ける（まだなければ。ids：自分で書いた比べ方の木の節が持つ印の並び。ADR-042） */
export function ensureIds(cont, ids = null) {
  if (ids) { setIds(cont, ids); return; }
  if (!cont.__ids) setIds(cont, cont.map(() => ({ __type__: 'CNodeId' })));
}

/** multiset の要素の並びを splice したときに、印の並びも同じに直す（印がなければ何もしない。ADR-042） */
export function spliceIds(cont, i, del, add = 0) {
  if (cont.__ids) cont.__ids.splice(i, del, ...Array.from({ length: add }, () => ({ __type__: 'CNodeId' })));
}

/** 写しに印の並びを付ける（記録の写し。clone は同じ印を同じ写しにする。ADR-042） */
export function cloneIds(src, dst, clone) {
  if (src.__ids) setIds(dst, src.__ids.map(x => clone(x)));
}

/** map・set のイテレーターを作る（i 番目の要素。i が要素の数なら end()） */
export function makeNodeIter(cont, i) {
  const xs = idsOf(cont);
  return { __type__: 'CNodeIter', cont, item: i >= xs.length ? END : xs[i], swaps: cont.__c?.swaps ?? 0, rehashes: htRehashes(cont) };
}

/** swap の前に取ったイテレーターを、swap のあとに使った（本物では相手のコンテナへ移って使える。エンジンはまねない） */
function swapUnsupported(loc) {
  return new CRuntimeError('unsupported', 'swap の前に取ったイテレーターを、swap のあとに使うことは、まだ対応していません（swap のあとで begin() などから取り直します）', loc,
    'using an iterator taken before swap is not supported yet');
}

export const isNodeIter = (v) => v?.__type__ === 'CNodeIter';

/**
 * イテレーターの値の、指すコンテナと位置（画面の見せ方とライブラリの JSON が使う。止めない）。イテレーターでなければ null。
 * { cont, index, end, erased, invalid, node }：end は end() の位置、erased は指していた要素を消した map・set のイテレーター、
 * invalid は使えなくなったイテレーター（erased のほか、領域の取り直し・要素の移動・再ハッシュのあと。ADR-050）、
 * moved は swap の前に取ったイテレーター（本物では相手のコンテナの要素を指す。エンジンはまねない）。invalid・moved の index は null。
 * node は map・set のイテレーター
 */
export function iterInfo(v) {
  const info = (cont, node, index, o = {}) => ({ cont, index, end: false, erased: false, invalid: false, moved: false, node, ...o });
  if (isNodeIter(v)) {
    const xs = idsOf(v.cont);
    if ((v.swaps ?? 0) !== (v.cont.__c?.swaps ?? 0)) return info(v.cont, true, null, { moved: true });
    if ((v.rehashes ?? 0) !== (v.cont.__c?.rehashCount ?? htRehashes(v.cont))) return info(v.cont, true, null, { invalid: true });
    // トレースの値は記録のときに写すので、end() の印は END そのものでなく写し（__type__ で見る）
    if (v.item?.__type__ === 'CEnd') return info(v.cont, true, xs.length, { end: true });
    const i = xs.indexOf(v.item);
    return i < 0 ? info(v.cont, true, null, { erased: true, invalid: true }) : info(v.cont, true, i);
  }
  if (v?.__type__ === 'CPtr' && v.gen !== undefined) {
    const h = staleEvent(v);
    if (h) return info(v.base, false, null, h.swap ? { moved: true } : { invalid: true });
    const { i, n } = position(v);
    return info(v.base, false, i, { end: i === n });
  }
  return null;
}

/** map・set のイテレーターの、要素の番号（end() は要素の数）。指す要素を消していたら未定義動作として止める */
export function nodeIndex(it, loc, verb = 'dereference') {
  if (it === UNINIT) throw new CRuntimeError('uninit', '値を入れていないイテレーターを使おうとしました', loc, `attempt to ${verb} a singular iterator.`);
  const xs = idsOf(it.cont);
  if ((it.swaps ?? 0) !== (it.cont.__c?.swaps ?? 0)) throw swapUnsupported(loc);
  // unordered_map・unordered_set：取ったあとにバケツを増やした（再ハッシュ）なら、すべてのイテレーターが使えなくなる（ADR-040。-D_GLIBCXX_DEBUG と同じ）
  if ((it.rehashes ?? 0) !== htRehashes(it.cont)) {
    throw new CRuntimeError('dangling', '使えなくなったイテレーターを使おうとしました（要素を入れたときにバケツの数が増えて、並びを入れ直した（再ハッシュ）ので、その前に取ったイテレーターは使えません。もう一度 begin()・find() などで取り直します）', loc,
      `attempt to ${verb} a singular iterator.`);
  }
  if (it.item === END) return xs.length;
  const i = xs.indexOf(it.item);
  if (i < 0) {
    throw new CRuntimeError('dangling', `使えなくなったイテレーターを使おうとしました（指していた要素を erase で消したので、そのイテレーターは使えません）`, loc,
      `attempt to ${verb} a singular iterator.`);
  }
  return i;
}

/** *it・it->first の場所（map は pair、set は要素。set の要素は const） */
export function nodePlace(it, elemType, loc) {
  const i = nodeIndex(it, loc);
  const xs = itemsOf(it.cont);
  if (i === xs.length) {
    throw new CRuntimeError('out-of-bounds', 'end() の位置のイテレーターが指す要素を使おうとしました（end() は最後の要素の次の位置で、要素はありません）', loc,
      'attempt to dereference a past-the-end iterator.');
  }
  return makePtr(it.cont, i * Math.max(elemType.size, 1), elemType);
}

/** ++it・--it */
export function nodeStep(it, delta, loc) {
  const i = nodeIndex(it, loc, delta > 0 ? 'increment' : 'decrement');
  const n = itemsOf(it.cont).length;
  if (delta > 0 && i === n) throw new CRuntimeError('out-of-bounds', 'end() の位置のイテレーターを、さらに先に進めようとしました（end() より先はありません）', loc, 'attempt to increment a past-the-end iterator.');
  if (delta < 0 && i === 0) throw new CRuntimeError('out-of-bounds', 'begin() の位置のイテレーターを、さらに前に戻そうとしました（begin() より前はありません）', loc, `attempt to decrement a ${stateEn(0, n)} iterator.`);
  return makeNodeIter(it.cont, i + delta);
}

/** it == jt（同じコンテナの同じ要素か、どちらも end()） */
export function nodeEqual(a, b, loc) {
  const i = nodeIndex(a, loc, 'compare'), j = nodeIndex(b, loc, 'compare');
  if (a.cont !== b.cont) {
    throw new CRuntimeError('pointer', '別々のコンテナのイテレーターを比べようとしました（同じコンテナの begin()・end() などと比べます）', loc,
      'attempt to compare iterators from different sequences.');
  }
  return i === j;
}

/**
 * vector・string のイテレーターを k 動かした新しいイテレーター（it + k・++it・it[k] の場所）。動かす前に使えるかを確かめ、
 * 新しいイテレーターにはいまの出来事の数を持たせる（動かした先は、いまの並びの中の位置）
 */
export function iterMove(p, k, loc, verb = 'advance') {
  advanceIter(p, k, loc, verb);
  return makeIter(p.base, position(p).i + k, p.to);
}

/** 2 つのイテレーターの距離（last - first） */
export function iterDistance(a, b, loc) {
  compareIters(a, b, loc);
  return position(a).i - position(b).i;
}

/** vector・string のイテレーターの、要素の番号 */
export function iterIndex(p) {
  return position(p).i;
}
