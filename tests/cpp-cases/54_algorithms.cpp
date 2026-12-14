// 関数を渡すアルゴリズム・書き換えるアルゴリズム・<numeric>（ADR-045）
#include <iostream>
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
struct Big {
    int limit;
    bool operator()(int x) const {
        return x > limit;
    }
};
// 関数オブジェクトは写しが呼ばれる（for_each のあとも元の n は 0 のまま）
struct Counter {
    int n;
    void operator()(int x) {
        n += x;
    }
};
bool isEven(int x) {
    return x % 2 == 0;
}
int main() {
    vector<int> v = {5, 2, 8, 3, 8, 1};
    auto it = find_if(v.begin(), v.end(), [](int x) { return x > 4 && x % 2 == 0; });
    cout << (it - v.begin()) << " " << *it << endl;
    cout << count_if(v.begin(), v.end(), isEven) << " ";
    cout << all_of(v.begin(), v.end(), [](int x) { return x > 0; }) << any_of(v.begin(), v.end(), Big{7}) << none_of(v.begin(), v.end(), Big{9}) << endl;
    int sum = 0;
    for_each(v.begin(), v.end(), [&sum](int &x) {
        x *= 2;
        sum += x;
    });
    cout << sum << " " << accumulate(v.begin(), v.end(), 0) << " " << accumulate(v.begin(), v.end(), 1LL, [](long long a, int b) { return a * b; }) << endl;
    v.erase(remove_if(v.begin(), v.end(), [](int x) { return x > 10; }), v.end());
    for (int x : v) cout << x << " ";
    cout << endl;
    vector<int> w(5);
    iota(w.begin(), w.end(), 1);
    transform(w.begin(), w.end(), w.begin(), [](int x) { return x * x; });
    vector<int> c(5);
    copy(w.begin(), w.end(), c.begin());
    fill(w.begin(), w.begin() + 2, 0);
    for (int x : c) cout << x << " ";
    for (int x : w) cout << x << " ";
    cout << endl;
    vector<string> s = {"a", "b", "b", "c", "a", "a"};
    auto e = unique(s.begin(), s.end());
    cout << (e - s.begin()) << ":";
    for (auto &t : s) cout << "[" << t << "]";
    cout << endl;
    auto r = remove(s.begin(), e, "b");
    for (auto &t : s) cout << "[" << t << "]";
    cout << (r - s.begin()) << endl;
    string text = "hello world";
    cout << count_if(text.begin(), text.end(), [](char ch) { return ch == 'o'; }) << " " << accumulate(s.begin(), s.end(), string("")) << endl;
    cout << gcd(12, 18) << " " << lcm(4, 6) << " " << gcd(-8, 12LL) << endl;
    int arr[4] = {4, 1, 3, 2};
    cout << *find_if(arr, arr + 4, [](int x) { return x < 2; }) << accumulate(arr, arr + 4, 0) << endl;
    Counter cnt = {0};
    for_each(w.begin(), w.end(), cnt);
    cout << cnt.n << " ";
    auto jt = find_if_not(c.begin(), c.end(), [](const int &x) { return x < 5; });
    cout << *jt << endl;
    // 型の違う書き込む先・小数の範囲を 0（int）から足すと、足すたびに int に切り捨てる（本物と同じ）
    vector<string> words = {"ab", "cde", "f"};
    vector<int> lens(3);
    transform(words.begin(), words.end(), lens.begin(), [](const string &t) { return (int)t.size(); });
    vector<double> dv = {1.5, 2.5, 3.5};
    cout << lens[0] << lens[1] << lens[2] << " " << accumulate(dv.begin(), dv.end(), 0) << " " << accumulate(dv.begin(), dv.end(), 0.0) << endl;
    char letters[5];
    iota(letters, letters + 4, 'a');
    letters[4] = '\0';
    cout << letters << " " << lcm(21, 6) << gcd(0, 0) << endl;
    return 0;
}
