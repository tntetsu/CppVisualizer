// 自分で書いた比べ方（ADR-036）：priority_queue・set に、operator< を書いた構造体・比べ方の型を使う
#include <iostream>
#include <queue>
#include <set>
#include <vector>
#include <string>
#include <functional>
using namespace std;
struct Node {
    int d;
    int v;
    bool operator<(const Node &o) const {
        return d > o.d;
    }
};
struct Task {
    int pri;
    string name;
};
bool operator>(const Task &a, const Task &b) {
    return a.pri > b.pri;
}
struct ByLen {
    bool operator()(const string &a, const string &b) const {
        return a.size() < b.size();
    }
};
struct Desc {
    bool operator()(int a, int b) const {
        return a > b;
    }
};
struct Point {
    int x;
    int y;
};
bool operator<(const Point &a, const Point &b) {
    if (a.x != b.x) {
        return a.x < b.x;
    }
    return a.y < b.y;
}
int main() {
    priority_queue<Node> pq;
    pq.push({5, 1});
    pq.push({2, 2});
    pq.push({7, 3});
    pq.push({1, 4});
    pq.emplace(Node{3, 5});
    while (!pq.empty()) {
        Node n = pq.top();
        pq.pop();
        cout << n.d << ":" << n.v << " ";
    }
    cout << endl;
    priority_queue<Task, vector<Task>, greater<Task>> tasks;
    tasks.push({3, "write"});
    tasks.push({1, "read"});
    tasks.push({2, "test"});
    cout << tasks.top().name << " " << tasks.size() << endl;
    tasks.pop();
    cout << tasks.top().name << endl;
    vector<int> xs = {4, 9, 1, 7};
    priority_queue<int, vector<int>, Desc> mins(xs.begin(), xs.end());
    mins.push(3);
    cout << mins.top() << endl;
    set<string, ByLen> words = {"apple", "kiwi", "banana", "fig", "pear"};
    words.insert("plum");
    words.insert("melon");
    words.emplace("grapefruit");
    for (const string &w : words) {
        cout << w << " ";
    }
    cout << words.count("abc") << words.count("ab") << endl;
    set<Point> pts;
    pts.insert({3, 1});
    pts.insert({1, 2});
    pts.insert({3, 0});
    pts.insert({2, 5});
    pts.insert({1, 2});
    pts.insert({4, 4});
    pts.insert({0, 9});
    pts.erase({3, 1});
    pts.erase({9, 9});
    set<Point> copy = pts;
    copy.insert({2, 2});
    copy.erase({0, 9});
    for (const Point &p : copy) {
        cout << p.x << "," << p.y << " ";
    }
    cout << pts.size() << " " << copy.size() << endl;
    set<int, Desc> down(xs.begin(), xs.end());
    down.insert(5);
    down.erase(9);
    for (int x : down) {
        cout << x << " ";
    }
    cout << endl;
    pts.clear();
    pts.insert({1, 1});
    cout << pts.size() << endl;
    cout << pts.erase({1, 1}) << " " << pts.size() << endl;   // 全部を消す（libstdc++ は clear）
    pts.insert({2, 2});
    cout << pts.count({2, 2}) << endl;
    set<int, Desc> big;
    for (int i = 1; i <= 10; i++) {
        big.insert(i);
    }
    big.erase(4);   // 左右に子のある節を消す（equal_range は上の端と下の端を両方探す）
    big.erase(7);
    big.erase(2);
    cout << big.size() << endl;
    return 0;
}
