// vector の要素への参照・ポインタ（ADR-050）：領域を取り直さなければ使える。代入の右辺で取り直しても、左辺は新しい領域の要素
#include <iostream>
#include <vector>
using namespace std;

vector<int> memo;

int fib(int n) {
    while ((int)memo.size() <= n) {
        memo.push_back(0);
    }
    if (n < 2) {
        return n;
    }
    memo[n] = fib(n - 1) + fib(n - 2);
    return memo[n];
}

int grow() {
    memo.push_back(1);
    memo.reserve(memo.capacity() + 1);
    return 7;
}

void add(vector<int> &a) {
    a.push_back(50);
    a[0] = a[0] + 1;
}

int main() {
    vector<int> v = {1, 2, 3};
    v.reserve(10);
    int &r = v[0];
    int *p = &v[1];
    v.push_back(4);
    r = 9;
    *p = 8;
    cout << v[0] << " " << v[1] << endl;
    vector<vector<int>> g = {{1, 2}};
    int &c = g[0][1];
    g.push_back({3});
    c = 6;
    cout << g[0][1] << endl;
    vector<int> w = {5};
    add(w);
    cout << w[0] << " " << w.size() << endl;
    int f = fib(9);
    cout << f << endl;
    memo[0] = grow();
    memo[1] += grow();
    memo.back() = grow();
    memo.back() += grow();
    cout << memo[0] << " " << memo[1] << " " << memo.back() << endl;
    return 0;
}
