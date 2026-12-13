// 構造化束縛の宣言（ADR-035）：auto・auto &・const auto & で、pair・構造体・配列・priority_queue の top を分ける
#include <iostream>
#include <queue>
#include <vector>
#include <string>
#include <utility>
#include <functional>
using namespace std;

struct Point {
    int x;
    int y;
};

pair<int, string> lookup(int id) {
    return {id * 10, "item"};
}

Point mid(Point a, Point b) {
    return {(a.x + b.x) / 2, (a.y + b.y) / 2};
}

int main() {
    pair<int, string> p(1, "a");
    auto [n, s] = p;
    n = 5;
    s += "b";
    auto &[r, t] = p;
    r = 7;
    t += "c";
    cout << n << s << " " << p.first << p.second << endl;
    const auto &[price, name] = lookup(3);
    cout << price << name << endl;
    Point q = {3, 4};
    auto [x, y] = q;
    auto &[qx, qy] = q;
    auto [unusedX, unusedY] = q;   // どの名前も使わない：g++ と同じく注意を出す
    const auto &[unusedP, unusedS] = p;   // 参照で受け取って使わない：g++ は unused と書く
    auto [quietN, quietS] = p;   // 写しに string がある：g++ は何も言わない（後始末が要るので「使った」とみなす）
    qx = 9;
    const auto [cx, cy] = mid(q, {1, 2});
    cout << x << y << " " << q.x << " " << cx << cy << endl;
    int a[3] = {8, 9, 10};
    auto &[u, v, w] = a;
    v = 0;
    cout << u << a[1] << w << endl;
    vector<pair<string, int>> stock = {{"apple", 3}, {"fig", 1}};
    auto &[key, count] = stock[1];
    count += 1;
    cout << key << stock[1].second << endl;
    vector<vector<pair<int, int>>> adj = {{{1, 4}, {2, 1}}, {{3, 1}}, {{1, 2}, {3, 5}}, {}};
    vector<vector<pair<int, int>>> grid(2), more{{{7, 8}}}, none;   // 3 重のテンプレートの ( )・{ }・名前の並び
    grid[1].push_back({5, 6});
    cout << grid.size() << " " << grid[1][0].second << " " << more[0][0].first << " " << none.size() << endl;
    vector<int> dist(4, 1000);
    priority_queue<pair<int, int>, vector<pair<int, int>>, greater<pair<int, int>>> pq;
    dist[0] = 0;
    pq.push({0, 0});
    while (!pq.empty()) {
        auto [d, from] = pq.top();
        pq.pop();
        if (d > dist[from]) {
            continue;
        }
        for (auto [to, cost] : adj[from]) {
            if (dist[from] + cost < dist[to]) {
                dist[to] = dist[from] + cost;
                pq.push({dist[to], to});
            }
        }
    }
    for (int i = 0; i < 4; i++) {
        cout << dist[i] << " ";
    }
    cout << endl;
    return 0;
}
