// unordered_map・unordered_set：並び（範囲 for の順）とバケツの数が libstdc++ と同じ。イテレーター・erase・reserve・写し（ADR-040）
#include <iostream>
#include <string>
#include <vector>
#include <unordered_map>
#include <unordered_set>
using namespace std;
void show(const unordered_set<int> &s) {
    for (int x : s) {
        cout << x << " ";
    }
    cout << "| " << s.size() << " " << s.bucket_count() << endl;
}
int main() {
    unordered_set<int> s = {7, -3, 20, 33, 7, 46};
    show(s);
    for (int i = 0; i < 15; i++) {
        s.insert(i * 5);
    }
    show(s);
    s.erase(20);
    s.erase(99);
    show(s);
    {
        auto it = s.find(33);
        if (it != s.end()) {
            cout << "found " << *it << endl;
        }
    }
    for (auto jt = s.begin(); jt != s.end(); ) {
        if (*jt % 2 == 0) {
            jt = s.erase(jt);
        } else {
            ++jt;
        }
    }
    show(s);
    unordered_set<int> t = s;
    t.insert(1000);
    show(t);
    s.reserve(100);
    show(s);
    s.clear();
    show(s);
    vector<int> v = {4, 8, 15, 16, 23, 42};
    unordered_set<int> fromv(v.begin(), v.end());
    show(fromv);
    unordered_map<char, int> freq;
    string text = "hello world";
    for (char c : text) {
        freq[c]++;
    }
    for (auto &p : freq) {
        cout << p.first << p.second << " ";
    }
    cout << endl;
    unordered_map<double, string> dm;
    dm[1.5] = "a";
    dm[-0.0] = "z";
    dm[2.25] = "b";
    for (auto &[k, val] : dm) {
        cout << k << "=" << val << " ";
    }
    cout << endl;
    unordered_map<string, vector<int>> groups;
    groups["odd"].push_back(1);
    groups["even"].push_back(2);
    groups["odd"].push_back(3);
    for (auto &[name, xs] : groups) {
        cout << name << ":" << xs.size() << " ";
    }
    cout << groups.count("odd") << " " << groups.load_factor() << endl;
    {
        auto mt = groups.find("even");
        groups.erase(mt);
    }
    cout << groups.size() << endl;
    unordered_map<long long, int> big;
    big[-1] = 1;
    big[1LL << 40] = 2;
    big[0] = 3;
    for (auto &[k, val] : big) {
        cout << k << " ";
    }
    cout << endl;
    return 0;
}
