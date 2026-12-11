// 範囲 for の構造化束縛（ADR-029。台帳 XR-054）：map の要素・構造体・配列を [ ] で名前に分けて受け取る
#include <iostream>
#include <map>
#include <string>
#include <vector>
using namespace std;

struct Point {
    int x;
    int y;
};

int main() {
    map<string, int> score;
    score["bob"] = 70;
    score["alice"] = 85;
    for (auto& [name, s] : score) {
        s += 5;
    }
    for (const auto& [name, s] : score) {
        cout << name << " " << s << endl;
    }
    vector<Point> pts = {{1, 2}, {3, 4}};
    for (auto [x, y] : pts) {
        x = x * 10;
        cout << x << "," << y << endl;
    }
    for (auto& [x, y] : pts) {
        y = y + x;
    }
    cout << pts[0].y << " " << pts[1].y << endl;
    int grid[2][3] = {{1, 2, 3}, {4, 5, 6}};
    int total = 0;
    for (auto& [a, b, c] : grid) {
        total += a * 100 + b * 10 + c;
        if (total > 200) {
            break;
        }
    }
    cout << total << endl;
    Point arr[2] = {{5, 6}, {7, 8}};
    for (const auto [x, y] : arr) {
        cout << x + y << endl;
    }
    return 0;
}
