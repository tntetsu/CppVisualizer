// unordered：swap（バケツの数も入れ替わる）・bool のキー・emplace・s = { … }（reserve した数を残す）・m = { … }・at の例外の文面（ADR-040）
#include <iostream>
#include <unordered_set>
#include <unordered_map>
#include <string>
#include <stdexcept>
using namespace std;
int main() {
    unordered_set<int> a = {1, 2, 3};
    unordered_set<int> b;
    for (int i = 0; i < 20; i++) {
        b.insert(i * 7);
    }
    swap(a, b);
    a.insert(100);
    b.insert(100);
    cout << a.bucket_count() << " " << b.bucket_count() << endl;
    for (int x : b) {
        cout << x << " ";
    }
    cout << endl;
    unordered_map<bool, int> f;
    f[true] = 1;
    f[false] = 2;
    for (auto &[k, v] : f) {
        cout << k << v << " ";
    }
    cout << endl;
    unordered_set<string> e;
    e.emplace("x");
    e.emplace("y");
    for (const string &s : e) {
        cout << s;
    }
    cout << endl;
    unordered_set<int> s;
    s = {5, 3, 18, 1, 31, 44, 2};
    cout << s.bucket_count() << ":";
    for (int x : s) {
        cout << " " << x;
    }
    cout << endl;
    unordered_map<string, int> m;
    m = {{"a", 1}, {"b", 2}, {"a", 3}};
    cout << m.bucket_count() << " " << m.size() << " " << m["a"] << endl;
    try {
        m.at("zzz");
    } catch (const out_of_range &ex) {
        cout << ex.what() << endl;
    }
    s.rehash(50);
    s = {1, 2};
    cout << s.bucket_count() << endl;
    return 0;
}
