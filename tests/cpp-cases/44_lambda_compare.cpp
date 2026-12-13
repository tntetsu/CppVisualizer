// ラムダ式の比べ方（ADR-037）：priority_queue・set に decltype(cmp) を使い、pq(cmp)・s(cmp) で作る
#include <iostream>
#include <queue>
#include <set>
#include <vector>
#include <string>
using namespace std;
int main() {
    vector<int> dist = {5, 1, 3, 8, 2};
    auto byDist = [&](int a, int b) { return dist[a] > dist[b]; };
    dist[3] = 0;
    priority_queue<int, vector<int>, decltype(byDist)> pq(byDist);
    for (int i = 0; i < 5; i++) {
        pq.push(i);
    }
    while (!pq.empty()) {
        int v = pq.top();
        pq.pop();
        cout << v << " ";
    }
    cout << endl;
    auto byLen = [](const string &a, const string &b) {
        if (a.size() != b.size()) {
            return a.size() < b.size();
        }
        return a < b;
    };
    set<string, decltype(byLen)> words(byLen);
    words.insert("pear");
    words.insert("fig");
    words.insert("banana");
    words.insert("kiwi");
    words.insert("fig");
    words.emplace("apple");
    for (const string &w : words) {
        cout << w << " ";
    }
    cout << words.size() << " " << words.count("kiwi") << words.count("plum") << endl;
    set<string, decltype(byLen)> copy = words;
    copy.erase("banana");
    copy.insert("melon");
    for (const string &w : copy) {
        cout << w << " ";
    }
    cout << words.size() << " " << copy.size() << endl;
    int calls = 0;
    auto desc = [&calls](int a, int b) {
        calls++;
        return a > b;
    };
    set<int, decltype(desc)> down(desc);
    down.insert(4);
    down.insert(9);
    down.insert(1);
    down.insert(7);
    down.erase(9);
    for (int x : down) {
        cout << x << " ";
    }
    cout << (calls > 0) << endl;
    priority_queue<int, vector<int>, decltype(byDist)> pq2(byDist);
    pq2.push(4);
    pq2.push(0);
    priority_queue<int, vector<int>, decltype(byDist)> pq3 = pq2;
    pq3.push(1);
    cout << pq2.top() << " " << pq3.top() << " " << pq3.size() << endl;
    return 0;
}
