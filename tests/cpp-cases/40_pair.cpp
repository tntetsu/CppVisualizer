// pair（<utility>。ADR-033。台帳 XR-049 の前に要るもの）：作り方・first と second・make_pair・比べる演算・
// 比べ方の関数を渡さない sort・{ } で返す・push_back({ })・emplace_back
#include <iostream>
#include <utility>
#include <vector>
#include <string>
#include <algorithm>
using namespace std;

pair<int, int> divmod(int a, int b) {
    return {a / b, a % b};
}

int total(const pair<int, int>& p) {
    return p.first + p.second;
}

int none() {
    return {};
}

struct Bag {
    int n;
    void add(pair<int, int> p) {
        n += p.first * p.second;
    }
};

int main() {
    pair<int, int> zero;
    pair<int, double> a = {3, 1.5};
    pair<string, int> b("bob", 70);
    pair<int, int> q = divmod(17, 5);
    q.second += 10;
    cout << zero.first << " " << a.second << " " << b.first << " " << q.second << endl;
    auto c = make_pair(2, 'x');
    pair<string, int> d = make_pair("alice", 85);
    d = {"carol", 90};
    cout << c.second << " " << d.first << d.second << " " << total({4, 5}) << endl;
    pair<int, int> x(1, 9);
    pair<int, int> y(2, 0);
    bool lt = x < y;
    bool eq = x == make_pair(1, 9);
    cout << lt << eq << (x != y) << (y >= x) << endl;
    vector<pair<int, string>> v;
    v.push_back({3, "c"});
    v.push_back(make_pair(1, "z"));
    v.emplace_back(1, "a");
    sort(v.begin(), v.end());
    for (const auto& e : v) {
        cout << e.first << e.second << " ";
    }
    cout << endl;
    pair<int, int> m = max(x, y);
    swap(x, y);
    cout << m.first << " " << x.first << y.first << endl;
    Bag bag = {0};
    bag.add({3, 4});
    int k = 5;
    k = {};
    int j = 0;
    j = {8};
    cout << bag.n << " " << k << j << none() << endl;
    return 0;
}
