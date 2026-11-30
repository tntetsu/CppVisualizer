#include <iostream>
#include <vector>
#include <string>
#include <algorithm>
using namespace std;

struct P {
    string name;
    int score;
};

bool cmp(int x, int y) {
    cout << x << "," << y << " ";
    return x < y;
}

bool byLen(const string &a, const string &b) {
    return a.size() < b.size();
}

bool byScore(const P &a, const P &b) {
    return a.score > b.score;
}

int main() {
    vector<int> v = {5, 3, 8, 1, 9, 2, 7, 4, 6, 0, 11, 15, 13, 12, 14, 10, 19, 17, 16, 18};
    sort(v.begin(), v.end(), cmp);
    cout << endl;
    int a[5] = {4, 1, 3, 5, 2};
    bool (*f)(int, int) = cmp;
    sort(a, a + 5, f);
    cout << endl << a[0] << a[4] << endl;
    vector<string> w = {"ccc", "a", "bb", "dddd", "e"};
    sort(w.begin(), w.end(), byLen);
    for (const string &s : w) {
        cout << s << " ";
    }
    cout << endl;
    vector<P> ps = {{"x", 3}, {"y", 9}, {"z", 5}};
    sort(ps.begin(), ps.end(), byScore);
    cout << ps[0].name << ps[1].name << ps[2].name << endl;
    return 0;
}
