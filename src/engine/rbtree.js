/**
 * rbtree.js — libstdc++（GCC 13）の std::set の赤黒木の形（ADR-036）
 *
 * 自分で書いた比べ方（operator<・比べ方の型の operator()）の set は、本物と同じ回数・同じ順に比べ方を呼ぶため、木の形を
 * 本物と同じに持つ。比べ方を呼ぶ手順（挿入の位置を探す・equal_range・find）は interpreter.js が bits/stl_tree.h のとおりに書き、
 * ここは比べ方を呼ばない部分：挿入したあとと消したあとの組み替え（libstdc++ の src/c++98/tree.cc の
 * _Rb_tree_insert_and_rebalance・_Rb_tree_rebalance_for_erase を写したもの）・前の節・端の節・木の写し。
 *
 * 木は { root }。節は { val, left, right, parent, red, idx }（idx は中順の番号＝画面に見せる要素の並びの位置）。
 * libstdc++ の header（end()）は null で表す（親が null の節は根）。
 */

export const newTree = () => ({ root: null });

/** 要素の並び（配列）に木を付ける。数え上げに出ない（配列の中身・JSON・写しの仕組みが木をたどらない） */
export function attachTree(arr, tree) {
  Object.defineProperty(arr, '__rb', { value: tree, writable: true, configurable: true, enumerable: false });
  return tree;
}

/** 要素の並びに、比べ方のラムダ式の値（クロージャ。pq(cmp)。ADR-037）を付ける。木と同じく数え上げに出ない */
export function attachComparator(arr, cl) {
  Object.defineProperty(arr, '__cmp', { value: cl, writable: true, configurable: true, enumerable: false });
  return cl;
}

/** _Rb_tree_increment（中順の次。最後なら null） */
export function next(x) {
  if (x.right) {
    let y = x.right;
    while (y.left) y = y.left;
    return y;
  }
  let y = x.parent;
  while (y && x === y.right) { x = y; y = y.parent; }
  return y;
}

export function leftmost(tree) {
  let x = tree.root;
  while (x?.left) x = x.left;
  return x;
}

export function rightmost(tree) {
  let x = tree.root;
  while (x?.right) x = x.right;
  return x;
}

/** _Rb_tree_decrement（x は begin() でない節） */
export function prev(x) {
  if (x.left) {
    let y = x.left;
    while (y.right) y = y.right;
    return y;
  }
  let y = x.parent;
  while (y && x === y.left) { x = y; y = y.parent; }
  return y;
}

/** 中順に節を並べる */
export function inorder(tree) {
  const out = [];
  const walk = (x) => { if (!x) return; walk(x.left); out.push(x); walk(x.right); };
  walk(tree.root);
  return out;
}

function rotateLeft(tree, x) {
  const y = x.right;
  x.right = y.left;
  if (y.left) y.left.parent = x;
  y.parent = x.parent;
  if (x === tree.root) tree.root = y;
  else if (x === x.parent.left) x.parent.left = y;
  else x.parent.right = y;
  y.left = x;
  x.parent = y;
}

function rotateRight(tree, x) {
  const y = x.left;
  x.left = y.right;
  if (y.right) y.right.parent = x;
  y.parent = x.parent;
  if (x === tree.root) tree.root = y;
  else if (x === x.parent.right) x.parent.right = y;
  else x.parent.left = y;
  y.right = x;
  x.parent = y;
}

/** _Rb_tree_insert_and_rebalance：節 x を p の左（insertLeft）か右に付けて組み替える。p が null なら空の木の根にする */
export function insertAndRebalance(tree, insertLeft, x, p) {
  x.parent = p;
  x.left = x.right = null;
  x.red = true;
  if (!p) tree.root = x;
  else if (insertLeft) p.left = x;
  else p.right = x;
  while (x !== tree.root && x.parent.red) {
    const xpp = x.parent.parent;
    if (x.parent === xpp.left) {
      const y = xpp.right;
      if (y?.red) {
        x.parent.red = false;
        y.red = false;
        xpp.red = true;
        x = xpp;
      } else {
        if (x === x.parent.right) { x = x.parent; rotateLeft(tree, x); }
        x.parent.red = false;
        xpp.red = true;
        rotateRight(tree, xpp);
      }
    } else {
      const y = xpp.left;
      if (y?.red) {
        x.parent.red = false;
        y.red = false;
        xpp.red = true;
        x = xpp;
      } else {
        if (x === x.parent.left) { x = x.parent; rotateRight(tree, x); }
        x.parent.red = false;
        xpp.red = true;
        rotateLeft(tree, xpp);
      }
    }
  }
  tree.root.red = false;
}

/** _Rb_tree_rebalance_for_erase：節 z を木から外して組み替える */
export function eraseAndRebalance(tree, z) {
  let y = z, x, xParent;
  if (!y.left) x = y.right;
  else if (!y.right) x = y.left;
  else {
    y = y.right;
    while (y.left) y = y.left;
    x = y.right;
  }
  if (y !== z) {   // z の次の節 y を z の場所に移す
    z.left.parent = y;
    y.left = z.left;
    if (y !== z.right) {
      xParent = y.parent;
      if (x) x.parent = y.parent;
      y.parent.left = x;
      y.right = z.right;
      z.right.parent = y;
    } else xParent = y;
    if (tree.root === z) tree.root = y;
    else if (z.parent.left === z) z.parent.left = y;
    else z.parent.right = y;
    y.parent = z.parent;
    [y.red, z.red] = [z.red, y.red];
    y = z;   // 消すのは z（色は入れ替えた）
  } else {
    xParent = y.parent;
    if (x) x.parent = y.parent;
    if (tree.root === z) tree.root = x;
    else if (z.parent.left === z) z.parent.left = x;
    else z.parent.right = x;
  }
  if (!y.red) {
    while (x !== tree.root && (!x || !x.red)) {
      if (x === xParent.left) {
        let w = xParent.right;
        if (w.red) {
          w.red = false;
          xParent.red = true;
          rotateLeft(tree, xParent);
          w = xParent.right;
        }
        if ((!w.left || !w.left.red) && (!w.right || !w.right.red)) {
          w.red = true;
          x = xParent;
          xParent = xParent.parent;
        } else {
          if (!w.right || !w.right.red) {
            w.left.red = false;
            w.red = true;
            rotateRight(tree, w);
            w = xParent.right;
          }
          w.red = xParent.red;
          xParent.red = false;
          if (w.right) w.right.red = false;
          rotateLeft(tree, xParent);
          break;
        }
      } else {
        let w = xParent.left;
        if (w.red) {
          w.red = false;
          xParent.red = true;
          rotateRight(tree, xParent);
          w = xParent.left;
        }
        if ((!w.right || !w.right.red) && (!w.left || !w.left.red)) {
          w.red = true;
          x = xParent;
          xParent = xParent.parent;
        } else {
          if (!w.left || !w.left.red) {
            w.right.red = false;
            w.red = true;
            rotateLeft(tree, w);
            w = xParent.left;
          }
          w.red = xParent.red;
          xParent.red = false;
          if (w.left) w.left.red = false;
          rotateRight(tree, xParent);
          break;
        }
      }
    }
    if (x) x.red = false;
  }
}

/** 木の形を写す（set の写し。libstdc++ の _M_copy も形をそのまま写す）。vals は写した先の要素の並び（中順） */
export function cloneTree(tree, vals) {
  let i = 0;
  const copy = (x, parent) => {
    if (!x) return null;
    const n = { val: null, left: null, right: null, parent, red: x.red, idx: 0 };
    n.left = copy(x.left, n);
    n.idx = i;
    n.val = vals[i++];
    n.right = copy(x.right, n);
    return n;
  };
  return { root: copy(tree.root, null) };
}
