// map の pair のキーと、operator< を書いた構造体のキー（ADR-044）
#include <iostream>
#include <map>
#include <string>
using namespace std;

struct Cell {
    int r;
    int c;
    bool operator<(const Cell &o) const {
        if (r != o.r) {
            return r < o.r;
        }
        return c < o.c;
    }
};

int main() {
    // 構造体のキー：比べ方は本物と同じ回数・同じ順に呼ぶ
    map<Cell, int> cost;
    cost[{1, 1}] = 5;
    cost[{0, 2}] = 3;
    cost[{2, 0}] = 8;
    cost[{1, 0}] = 4;
    cost[{1, 1}] += 10;
    cost[{0, 0}] = 1;
    cost[{3, 3}] = 9;
    for (auto &[k, v] : cost) {
        cout << k.r << k.c << "=" << v << " ";
    }
    cout << endl;
    Cell q = {1, 0};
    cout << cost.count(q) << cost.count({5, 5}) << " " << cost.at({2, 0}) << endl;
    auto it = cost.begin();
    it = cost.find({0, 2});
    cout << it->second << " ";
    it = cost.lower_bound({1, 5});
    cout << it->first.r << it->first.c << " ";
    it = cost.upper_bound({1, 1});
    cout << it->first.r << it->first.c << endl;
    size_t removed = cost.erase({1, 0});
    cout << removed << cost.erase({7, 7}) << " " << cost.size() << endl;
    {
        // 消した要素のイテレーターは、gdb では解放したメモリを読むので、消したらすぐブロックを出る
        auto jt = cost.find({0, 0});
        jt = cost.erase(jt);
        cout << jt->first.r << jt->first.c << endl;
    }
    map<Cell, string> names = {{{2, 2}, "b"}, {{0, 1}, "a"}, {{2, 2}, "x"}, {{3, 0}, "c"}, {{2, 5}, "e"}};
    map<Cell, string> copy = names;
    copy[{2, 7}] = "m";   // 写した木の形のまま比べる（本物と同じ順に operator< を呼ぶ）
    for (auto &[k, v] : copy) {
        cout << k.r << k.c << v << " ";
    }
    cout << names.size() << endl;
    // pair のキー：first、等しければ second の順
    map<pair<int, int>, int> dist;
    dist[{2, 3}] = 4;
    dist[make_pair(1, 1)] = 2;
    dist[{2, -1}] += 7;
    for (auto &[k, v] : dist) {
        cout << k.first << "," << k.second << "=" << v << " ";
    }
    cout << dist.count({2, 3}) << endl;
    return 0;
}
