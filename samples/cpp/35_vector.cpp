#include <iostream>
#include <vector>
#include <string>
#include <algorithm>
using namespace std;

struct Item {
    string name;
    int price;
};

int sum(const vector<int> &v) {
    int s = 0;
    for (int x : v) {
        s += x;
    }
    return s;
}

vector<int> squares(int n) {
    vector<int> r;
    for (int i = 1; i <= n; i++) {
        r.push_back(i * i);
    }
    return r;
}

void doubleAll(vector<int> &v) {
    for (int i = 0; i < v.size(); i++) {
        v[i] *= 2;
    }
}

int main() {
    vector<int> v = {5, 3, 8, 1};
    v.push_back(7);
    cout << v.size() << " " << v[0] << " " << v.back() << " " << sum(v) << endl;
    sort(v.begin(), v.end());
    for (int x : v) {
        cout << x << " ";
    }
    cout << endl;
    reverse(v.begin(), v.end());
    cout << v.front() << " " << v.at(1) << endl;
    doubleAll(v);
    cout << v[0] << endl;
    vector<int> sq = squares(4);
    cout << sq[3] << " " << sq.empty() << endl;
    vector<int> zeros(3);
    vector<int> sevens(2, 7);
    cout << zeros[2] << sevens[1] << zeros.size() << endl;
    vector<vector<int>> grid(2, vector<int>(3, 1));
    grid[1][2] = 9;
    cout << grid[1][2] << grid[0][0] << grid.size() << grid[0].size() << endl;
    vector<string> names;
    names.push_back("bob");
    names.push_back("alice");
    sort(names.begin(), names.end());
    cout << names[0] << " " << names[1] << endl;
    vector<Item> items = {{"pen", 100}, {"book", 500}};
    items[0].price += 20;
    cout << items[0].name << items[0].price << items.size() << endl;
    v.pop_back();
    v.resize(2);
    cout << v.size() << endl;
    vector<int> copy = v;
    copy[0] = -1;
    cout << v[0] << " " << copy[0] << endl;
    int a[5] = {4, 2, 5, 1, 3};
    sort(a, a + 5);
    cout << a[0] << a[4] << max(3, 9) << min(2.5, 1.5) << endl;
    int p = 1, q = 2;
    swap(p, q);
    cout << p << q << endl;
    v.clear();
    cout << v.size() << v.empty() << endl;
    return 0;
}
