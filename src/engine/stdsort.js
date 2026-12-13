/**
 * stdsort.js — libstdc++（GCC 13）の std::sort の手順を、そのまま写したもの（Phase 6b。ADR-010 の追記）
 *
 * 比べ方の関数の中で止まると、呼び出し元の vector の並べ替えの途中が見える（メモリのビュー・gdb）。本物と同じに見せるため、
 * 比べる順と、要素を動かす時期を libstdc++ の bits/stl_algo.h・bits/stl_heap.h と同じにする：
 *   __introsort_loop（16 個を超える間、3 つの中央を先頭に置いて分ける。深さの限度を超えたらヒープソート）→ __final_insertion_sort
 *
 * 位置は範囲の先頭からの番号（0 … n - 1）。手順の中で要素を取り出した値（val・value）は ops.take が返す「取り出した値」で表す。
 * ops：
 *   less(a, b)：比べ方の関数を呼ぶ（a・b は位置か取り出した値）。真なら a が先
 *   swap(i, j)：std::iter_swap
 *   take(i)：val = std::move(*i)（取り出した値を返す。std::string は取り出したあと空になる）
 *   put(i, v)：*i = std::move(v)
 *   move(from, to)：*to = std::move(*from)
 *   outside()：位置が範囲の外に出た（比べ方の関数が「より小さい」になっていない。本物は範囲の外を読む）
 */

const THRESHOLD = 16;   // _S_threshold

const lg = (n) => 31 - Math.clz32(n);   // std::__lg

export function stdSort(n, ops) {
  if (n === 0) return;
  introsortLoop(0, n, lg(n) * 2, ops);
  finalInsertionSort(0, n, ops);
}

function introsortLoop(first, last, depth, ops) {
  while (last - first > THRESHOLD) {
    if (depth === 0) {
      partialSort(first, last, last, ops);
      return;
    }
    --depth;
    const cut = unguardedPartitionPivot(first, last, ops);
    introsortLoop(cut, last, depth, ops);
    last = cut;
  }
}

function unguardedPartitionPivot(first, last, ops) {
  const mid = first + Math.floor((last - first) / 2);
  moveMedianToFirst(first, first + 1, mid, last - 1, ops);
  return unguardedPartition(first + 1, last, first, ops);
}

function moveMedianToFirst(result, a, b, c, ops) {
  if (ops.less(a, b)) {
    if (ops.less(b, c)) ops.swap(result, b);
    else if (ops.less(a, c)) ops.swap(result, c);
    else ops.swap(result, a);
  } else if (ops.less(a, c)) ops.swap(result, a);
  else if (ops.less(b, c)) ops.swap(result, c);
  else ops.swap(result, b);
}

function unguardedPartition(first, last, pivot, ops) {
  const lo = pivot, hi = last;   // 範囲（番兵がないので、比べ方が正しくないと外に出る）
  for (;;) {
    while (ops.less(first, pivot)) { ++first; if (first >= hi) ops.outside(); }
    --last;
    while (ops.less(pivot, last)) { --last; if (last < lo) ops.outside(); }
    if (!(first < last)) return first;
    ops.swap(first, last);
    ++first;
  }
}

function finalInsertionSort(first, last, ops) {
  if (last - first > THRESHOLD) {
    insertionSort(first, first + THRESHOLD, ops);
    for (let i = first + THRESHOLD; i !== last; ++i) unguardedLinearInsert(i, first, ops);
  } else {
    insertionSort(first, last, ops);
  }
}

function insertionSort(first, last, ops) {
  if (first === last) return;
  for (let i = first + 1; i !== last; ++i) {
    if (ops.less(i, first)) {
      const val = ops.take(i);
      for (let k = i; k > first; --k) ops.move(k - 1, k);   // std::move_backward(first, i, i + 1)
      ops.put(first, val);
    } else {
      unguardedLinearInsert(i, first, ops);
    }
  }
}

/** lo：範囲の先頭（番兵がないので、比べ方が正しくないと外に出る） */
function unguardedLinearInsert(last, lo, ops) {
  const val = ops.take(last);
  let next = last - 1;
  if (next < lo) ops.outside();
  while (ops.less(val, next)) {
    ops.move(next, last);
    last = next;
    --next;
    if (next < lo) ops.outside();
  }
  ops.put(last, val);
}

// ── ヒープソート（深さの限度を超えたとき。std::__partial_sort(first, last, last)） ──

function partialSort(first, middle, last, ops) {
  heapSelect(first, middle, last, ops);
  sortHeap(first, middle, ops);
}

function heapSelect(first, middle, last, ops) {
  makeHeap(first, middle, ops);
  for (let i = middle; i < last; ++i) if (ops.less(i, first)) popHeap(first, middle, i, ops);
}

export function makeHeap(first, last, ops) {
  if (last - first < 2) return;
  const len = last - first;
  let parent = Math.floor((len - 2) / 2);
  for (;;) {
    const value = ops.take(first + parent);
    adjustHeap(first, parent, len, value, ops);
    if (parent === 0) return;
    parent--;
  }
}

export function adjustHeap(first, holeIndex, len, value, ops) {
  const topIndex = holeIndex;
  let secondChild = holeIndex;
  while (secondChild < Math.floor((len - 1) / 2)) {
    secondChild = 2 * (secondChild + 1);
    if (ops.less(first + secondChild, first + (secondChild - 1))) secondChild--;
    ops.move(first + secondChild, first + holeIndex);
    holeIndex = secondChild;
  }
  if ((len & 1) === 0 && secondChild === Math.floor((len - 2) / 2)) {
    secondChild = 2 * (secondChild + 1);
    ops.move(first + (secondChild - 1), first + holeIndex);
    holeIndex = secondChild - 1;
  }
  pushHeap(first, holeIndex, topIndex, value, ops);
}

export function pushHeap(first, holeIndex, topIndex, value, ops) {
  let parent = Math.floor((holeIndex - 1) / 2);
  while (holeIndex > topIndex && ops.less(first + parent, value)) {
    ops.move(first + parent, first + holeIndex);
    holeIndex = parent;
    parent = Math.floor((holeIndex - 1) / 2);
  }
  ops.put(first + holeIndex, value);
}

function sortHeap(first, last, ops) {
  while (last - first > 1) {
    --last;
    popHeap(first, last, last, ops);
  }
}

export function popHeap(first, last, result, ops) {
  const value = ops.take(result);
  ops.move(first, result);
  adjustHeap(first, 0, last - first, value, ops);
}
