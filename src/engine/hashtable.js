/**
 * hashtable.js — libstdc++（GCC 13）の std::unordered_map・std::unordered_set のハッシュ表の並び（ADR-040）
 *
 * 範囲 for などで回す順（要素のつながりの順）を本物と同じにするため、ハッシュの値・バケツの数の増え方・要素を入れる位置を
 * libstdc++ のとおりにまねる。要素の並び（画面に見せる順）は、本物の 1 本につながった要素の順そのもの。
 *
 * - ハッシュ：整数・文字・bool は値そのもの（size_t にした値）。string・float・double は _Hash_bytes（MurmurHash2 の 64 ビット版、
 *   種は 0xc70f6907。src/c++11/hash_bytes.cc）。0.0 と -0.0 は 0
 * - バケツの番号は ハッシュ % バケツの数。バケツの数は _Prime_rehash_policy（最大の負荷率 1.0）：はじめは 1、最初に入れるとき 13、
 *   要素の数がバケツの数を超えると、2 倍以上の素数（本物の素数の表 __prime_list）に増やす（src/c++11/hashtable_c++0x.cc）
 * - 入れる位置（bits/hashtable.h の _M_insert_bucket_begin）：そのバケツに要素があれば、そのバケツの先頭の要素の前。
 *   空のバケツなら、つながりの先頭。同じバケツの要素はいつも続いて並ぶので、並びの配列の上でこのとおりにできる
 * - 増やすとき（_M_rehash_aux）：前のつながりの順に、新しいバケツの数で同じように入れ直す
 * - 消すとき：つながりから外すだけ（ほかの要素の順は変わらない）。clear はバケツの数を変えない
 *
 * 状態（バケツの数 n・次に増やす要素の数 next・増やした回数 rehashes）は、要素の並びを持つ値（set は配列、map は CppMap）に、
 * 数え上げに出ない __ht として付ける（赤黒木の __rb と同じ。写すときは memory.js が写す）。
 * tests/hashtable.test.js が、乱数の操作の列で本物（g++）と並び・バケツの数を比べる。
 */
import { CChar, isCppString } from './memory.js';
import { isFloating, T } from './types.js';

// ── ハッシュ（std::hash） ──────────────────────────────────────────────────────

const M64 = (1n << 64n) - 1n;
const MUL = (0xc6a4a793n << 32n) + 0x5bd1e995n;
const shiftMix = (v) => v ^ (v >> 47n);

/** std::_Hash_bytes（64 ビットの size_t。種は std::hash の 0xc70f6907） */
export function hashBytes(bytes, seed = 0xc70f6907n) {
  const len = bytes.length;
  let hash = (seed ^ ((BigInt(len) * MUL) & M64)) & M64;
  const aligned = len & ~7;
  for (let p = 0; p < aligned; p += 8) {
    let w = 0n;
    for (let k = 7; k >= 0; k--) w = (w << 8n) | BigInt(bytes[p + k] & 0xff);
    hash ^= (shiftMix((w * MUL) & M64) * MUL) & M64;
    hash = (hash * MUL) & M64;
  }
  if (len & 7) {
    let w = 0n;
    for (let k = len - 1; k >= aligned; k--) w = (w << 8n) | BigInt(bytes[k] & 0xff);
    hash ^= w;
    hash = (hash * MUL) & M64;
  }
  hash = (shiftMix(hash) * MUL) & M64;
  return shiftMix(hash);
}

/** キーの値 k（型 t）の std::hash の値（BigInt。size_t） */
export function hashKey(k, t) {
  if (isCppString(k)) return hashBytes(k.bytes);
  if (isFloating(t)) {
    const x = Number(k);
    if (x === 0) return 0n;   // 0.0 と -0.0 は同じハッシュ（libstdc++ の hash<double>）
    const b = t === T.float ? new Uint8Array(new Float32Array([x]).buffer) : new Uint8Array(new Float64Array([x]).buffer);
    return hashBytes([...b]);
  }
  // 整数・文字・bool：値そのもの（size_t にした値）
  const n = k instanceof CChar ? k.code : typeof k === 'boolean' ? (k ? 1 : 0) : k;
  return BigInt.asUintN(64, BigInt(n));
}

// ── バケツの数（_Prime_rehash_policy） ───────────────────────────────────────────

/** _M_next_bkt の小さい数の表（n < 14） */
const FAST_BKT = [2, 2, 2, 3, 5, 5, 7, 7, 11, 11, 11, 11, 13, 13];
/**
 * __prime_list のうち 17 から（_M_next_bkt が lower_bound で探す所）。本物の _M_next_bkt に 14 から順に聞いて取り出した
 * （1 億まで。それより多い要素は扱わない）
 */
const PRIMES = [17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97, 103, 109, 113, 127, 137, 139, 149, 157, 167, 179, 193,
  199, 211, 227, 241, 257, 277, 293, 313, 337, 359, 383, 409, 439, 467, 503, 541, 577, 619, 661, 709, 761, 823, 887, 953, 1031, 1109, 1193, 1289,
  1381, 1493, 1613, 1741, 1879, 2029, 2179, 2357, 2549, 2753, 2971, 3209, 3469, 3739, 4027, 4349, 4703, 5087, 5503, 5953, 6427, 6949, 7517, 8123,
  8783, 9497, 10273, 11113, 12011, 12983, 14033, 15173, 16411, 17749, 19183, 20753, 22447, 24281, 26267, 28411, 30727, 33223, 35933, 38873, 42043,
  45481, 49201, 53201, 57557, 62233, 67307, 72817, 78779, 85229, 92203, 99733, 107897, 116731, 126271, 136607, 147793, 159871, 172933, 187091,
  202409, 218971, 236897, 256279, 277261, 299951, 324503, 351061, 379787, 410857, 444487, 480881, 520241, 562841, 608903, 658753, 712697, 771049,
  834181, 902483, 976369, 1056323, 1142821, 1236397, 1337629, 1447153, 1565659, 1693859, 1832561, 1982627, 2144977, 2320627, 2510653, 2716249,
  2938679, 3179303, 3439651, 3721303, 4026031, 4355707, 4712381, 5098259, 5515729, 5967347, 6456007, 6984629, 7556579, 8175383, 8844859, 9569143,
  10352717, 11200489, 12117689, 13109983, 14183539, 15345007, 16601593, 17961079, 19431899, 21023161, 22744717, 24607243, 26622317, 28802401,
  31160981, 33712729, 36473443, 39460231, 42691603, 46187573, 49969847, 54061849, 58488943, 63278561, 68460391, 74066549, 80131819, 86693767,
  93793069, 101473717];

/** _M_next_bkt(n)：n 以上のバケツの数（next を書き換える。n が 0 なら 1 で、next は 0 のまま） */
function nextBkt(st, n) {
  if (n < FAST_BKT.length) {
    if (n === 0) return 1;
    st.next = FAST_BKT[n];
    return FAST_BKT[n];
  }
  let lo = 0, hi = PRIMES.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (PRIMES[m] < n) lo = m + 1; else hi = m; }
  st.next = PRIMES[lo];
  return PRIMES[lo];
}

/** _M_need_rehash：ins 個を入れる前に、バケツを増やすか（増やすなら新しい数、増やさないなら 0） */
function needRehash(st, nElt, ins) {
  if (nElt + ins <= st.next) return 0;
  // next が 0（まだ何も入れていない）なら、はじめのバケツの数は 11 個分から
  const minBkts = Math.max(nElt + ins, st.next ? 0 : 11);
  if (minBkts >= st.n) return nextBkt(st, Math.max(Math.floor(minBkts) + 1, st.n * 2));
  st.next = st.n;
  return 0;
}

// ── 状態と並び ─────────────────────────────────────────────────────────────

/** 値（set の配列・map の CppMap）のハッシュ表の状態（なければ、空のものを付ける） */
export function htState(holder) {
  if (!holder.__ht) Object.defineProperty(holder, '__ht', { value: { n: 1, next: 0, rehashes: 0 }, writable: true, configurable: true, enumerable: false });
  return holder.__ht;
}

/** 写す（写しのコンストラクタ・代入は、バケツの数も負荷の決まりも元と同じにする。libstdc++ の _M_assign） */
export function copyHt(dst, src) {
  if (!src.__ht) { if (dst.__ht) dst.__ht = null; return; }
  Object.defineProperty(dst, '__ht', { value: { ...src.__ht, rehashes: dst.__ht?.rehashes ?? 0 }, writable: true, configurable: true, enumerable: false });
}

/** 並び items の中で、キー k（ハッシュ h）を入れる位置（バケツの先頭の要素の前。空のバケツならつながりの先頭） */
function placeIndex(items, hashes, h, n) {
  const b = h % BigInt(n);
  const i = hashes.findIndex(x => x % BigInt(n) === b);
  return i < 0 ? 0 : i;
}

/** バケツの数を n にして、並びを入れ直す（_M_rehash_aux） */
function rehashTo(st, items, keyOf, t, n) {
  const old = items.slice();
  const hashes = [];
  items.length = 0;
  for (const x of old) {
    const h = hashKey(keyOf(x), t);
    const i = placeIndex(items, hashes, h, n);
    items.splice(i, 0, x);
    hashes.splice(i, 0, h);
  }
  st.n = n;
  st.rehashes++;
}

/**
 * 新しい要素（キー k）を入れる位置を返す（要素はまだ入れない。呼ぶ側が items.splice(i, 0, 要素) で入れる）。
 * 入れる前にバケツを増やすなら、並びを入れ直す（そのときは、前に取ったイテレーターが使えなくなる）
 */
export function htInsertIndex(holder, items, keyOf, k, t) {
  const st = htState(holder);
  const r = needRehash(st, items.length, 1);
  if (r) rehashTo(st, items, keyOf, t, r);
  const hashes = items.map(x => hashKey(keyOf(x), t));
  return placeIndex(items, hashes, hashKey(k, t), st.n);
}

/** rehash(n)（reserve(n) は rehash(ceil(n / 1.0))）：要素の数 + 1 と n の大きいほう以上の素数にする。同じ数なら何もしない */
export function htRehash(holder, items, keyOf, t, n) {
  const st = htState(holder);
  const saved = st.next;
  const want = nextBkt(st, Math.max(items.length + 1, n));
  if (want !== st.n) rehashTo(st, items, keyOf, t, want);
  else st.next = saved;
}

/**
 * c = { … }（operator=(initializer_list)）の、入れる前の手順：中身を空にし、{ } の要素の数に足りないバケツの数なら増やす
 * （減らさない。利用者が reserve した数を残す）。要素はそのあと 1 つずつ入れる
 */
export function htPrepareAssign(holder, items, keyOf, t, count) {
  items.length = 0;
  const st = htState(holder);
  if (st.n < count) htRehash(holder, items, keyOf, t, count);
}

/** bucket_count() */
export function htBucketCount(holder) {
  return holder.__ht?.n ?? 1;
}

/** 増やした回数（イテレーターを取ったときに持たせ、増やしたあとに使ったら止める） */
export function htRehashes(holder) {
  return holder?.__ht?.rehashes ?? 0;
}
