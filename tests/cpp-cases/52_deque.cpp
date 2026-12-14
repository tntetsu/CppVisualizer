// deque：先頭にも後ろにも足せる・消せる並び（ADR-043）
#include <iostream>
#include <deque>
#include <string>
#include <vector>
#include <algorithm>
using namespace std;

int main() {
    deque<int> d;
    d.push_back(3);
    d.push_back(4);
    d.push_front(2);
    d.push_front(1);
    cout << d.size() << " " << d.front() << " " << d.back() << " " << d[2] << " " << d.at(1) << endl;
    {
        // 先頭に足しても、前に取った参照は同じ要素を指したまま（参照・イテレーターは、clear の前にブロックを出る）
        int &mid = d[1];
        d.push_front(0);
        d.emplace_front(-1);
        d.emplace_back(5);
        mid = 20;
        for (int x : d) {
            cout << x << " ";
        }
        cout << endl;
        d.pop_front();
        d.pop_back();
        cout << d.front() << " " << d.back() << " " << mid << endl;
        // イテレーター：ランダムアクセス
        auto it = d.begin();
        it = it + 2;
        cout << *it << " " << (d.end() - d.begin()) << endl;
        sort(d.begin(), d.end());
        reverse(d.begin(), d.end());
        for (int x : d) {
            cout << x << " ";
        }
        cout << endl;
        // 途中に入れる・消す
        auto pos = d.begin();
        pos = d.insert(d.begin() + 1, 7);
        cout << *pos << " " << d.size() << endl;
        pos = d.erase(d.begin() + 3);
        cout << *pos << " " << d.size() << endl;
        d.erase(d.begin());
        d.insert(d.end(), 2, 9);
        for (int x : d) {
            cout << x << " ";
        }
        cout << endl;
    }
    d.resize(3);
    deque<int> e = d;
    e.push_front(100);
    cout << d.size() << " " << e.size() << " " << e[1] << endl;
    // イテレーターの範囲から作る（vector からも、vector へも）
    vector<int> part(e.begin() + 1, e.end());
    deque<int> again(part.begin(), part.end());
    cout << part.size() << " " << again.front() << endl;
    d.clear();
    cout << d.empty() << endl;
    // 0-1 BFS：重さ 0 の辺は先頭に、重さ 1 の辺は後ろに
    deque<string> words = {"b", "c"};
    words.push_front("a");
    deque<int> zeros(3, 0);
    zeros.front() = 4;
    zeros.back() += 6;
    cout << words.front() << words.back() << words.size() << " " << zeros[0] << zeros[1] << zeros[2] << endl;
    deque<int> q;
    q.push_back(0);
    int dist[5] = {9, 9, 9, 9, 9};
    dist[0] = 0;
    int w[4] = {1, 0, 1, 0};
    while (!q.empty()) {
        int u = q.front();
        q.pop_front();
        if (u == 4) {
            continue;
        }
        int v = u + 1;
        if (dist[u] + w[u] < dist[v]) {
            dist[v] = dist[u] + w[u];
            if (w[u] == 0) {
                q.push_front(v);
            } else {
                q.push_back(v);
            }
        }
    }
    for (int x : dist) {
        cout << x << " ";
    }
    cout << endl;
    return 0;
}
