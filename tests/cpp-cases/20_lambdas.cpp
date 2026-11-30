#include <iostream>
#include <vector>
#include <algorithm>
#include <string>
using namespace std;

struct Point {
    int x;
    int y;
};

int main() {
    int base = 10;
    int count = 0;
    auto add = [base](int x) {
        return x + base;
    };
    auto bump = [&count](int k) {
        count += k;
    };
    cout << add(5) << endl;
    bump(3);
    bump(4);
    cout << count << endl;
    base = 100;
    cout << add(5) << endl;
    vector<int> v = {5, 3, 8, 1, 9, 2};
    sort(v.begin(), v.end(), [](int a, int b) {
        return a > b;
    });
    for (int x : v) {
        cout << x << " ";
    }
    cout << endl;
    int limit = 4;
    int n = 0;
    auto over = [&](int x) {
        if (x > limit) {
            n++;
        }
    };
    for (int x : v) {
        over(x);
    }
    cout << n << endl;
    auto twice = [=](int x) -> double {
        return (x + limit) * 2.5;
    };
    cout << twice(2) << endl;
    // 1 行に書いたラムダ式・引数のないラムダ式・文字列を返すラムダ式・構造体の値のキャプチャ
    vector<string> words = {"pear", "fig", "apple"};
    sort(words.begin(), words.end(), [](const string &a, const string &b) { return a.size() < b.size(); });
    cout << words[0] << words[1] << words[2] << endl;
    int total = 0;
    auto addAll = [&total, &v] {
        for (int x : v) {
            total += x;
        }
    };
    addAll();
    cout << total << endl;
    string who = "Taro";
    auto greet = [who](string msg) -> string {
        return msg + ", " + who;
    };
    string g = greet("Hello");
    cout << g << endl;
    Point p = {3, 4};
    auto dist2 = [p]() { return p.x * p.x + p.y * p.y; };
    p.x = 10;
    cout << dist2() << endl;
    return 0;
}
