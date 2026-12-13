/**
 * rbtree.test.js — 自分で書いた比べ方の set の赤黒木（ADR-036。src/engine/rbtree.js）を、本物の g++ と比べる
 *
 * set の比べ方は、木の形で呼ばれる回数と順が決まる。乱数で作った多数の insert・erase・count を、比べ方の関数が
 * 呼ばれた順（引数の組）のハッシュと、最後の要素の並びで、g++ と比べる。挿入・削除のあとの組み替えのどの通りが
 * 違っても、どこかで比べる順がずれてハッシュが変わる。gdb とは比べない（呼び出しが多く遅いので。少ない操作の
 * gdb との比較は tests/cpp-cases/43_user_compare.cpp）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runC } from '../src/engine/c-debugger.js';
import { runGpp } from './tools/gcc-oracle.js';

/** seed から決まる操作の列のプログラム（線形合同法。値は 0〜range-1） */
function program(seed, ops, range) {
  return `#include <iostream>
#include <set>
using namespace std;
long long h = 0;
int calls = 0;
struct Cmp {
    bool operator()(int a, int b) const {
        h = (h * 31 + a * 7 + b + 1) % 1000000007;
        calls++;
        return a < b;
    }
};
int main() {
    set<int, Cmp> s;
    unsigned int x = ${seed};
    int found = 0;
    for (int i = 0; i < ${ops}; i++) {
        x = x * 1103515245 + 12345;
        int op = (x >> 16) % 3;
        x = x * 1103515245 + 12345;
        int v = (x >> 16) % ${range};
        if (op == 0) {
            s.insert(v);
        } else if (op == 1) {
            s.erase(v);
        } else {
            found += (int)s.count(v);
        }
    }
    cout << h << " " << calls << " " << found << " " << s.size() << endl;
    for (int v : s) {
        cout << v << " ";
    }
    cout << endl;
    return 0;
}
`;
}

for (const [seed, ops, range] of [[1, 400, 40], [7, 400, 25], [42, 600, 60], [2026, 300, 12]]) {
  test(`ADR-036：set の赤黒木の比べる順が g++ と同じ（seed ${seed}・${ops} 回・値 0〜${range - 1}）`, () => {
    const src = program(seed, ops, range);
    const real = runGpp(src);
    assert.equal(real.compileError ?? null, null);
    const r = runC(src, { lang: 'cpp', maxSteps: 5_000_000 });
    assert.equal(Buffer.from(r.stdout).toString(), real.stdout.toString());
  });
}
