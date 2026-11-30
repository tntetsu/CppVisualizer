#include <iostream>
#include <vector>
#include <map>
#include <string>
#include <algorithm>
#include <stdexcept>
using namespace std;

int total(map<string, int> m) {
    int t = 0;
    for (auto &p : m) {
        t += p.second;
    }
    m["extra"] = 100;
    return t;
}

int main() {
    vector<vector<int>> m = {{1, 2}, {3}};
    m[1].push_back(4);
    cout << m[0][1] << m[1][1] << m.size() << endl;
    vector<int> v = {5, 6, 7};
    v.at(0) = 9;
    v.front() += 1;
    v.back() = 0;
    cout << v[0] << v[2] << endl;
    map<string, int> stock = {{"apple", 3}, {"pear", 1}};
    stock.at("pear") = 8;
    map<string, int> backup = stock;
    backup["apple"] = 0;
    cout << stock["apple"] << backup["apple"] << total(stock) << stock.size() << endl;
    vector<string> words = {"ab", "a", "abc", "b"};
    sort(words.begin(), words.end());
    for (const string &w : words) {
        cout << w << " ";
    }
    cout << endl;
    vector<vector<int>> grid = vector<vector<int>>(2);
    grid[0].push_back(1);
    cout << grid.size() << grid[0].size() << grid[1].size() << endl;
    map<int, int> empty = map<int, int>();
    cout << empty.size() << sizeof(string) << sizeof(vector<int>) << endl;
    try {
        throw out_of_range("x");
    } catch (const runtime_error &e) {
        cout << "runtime" << endl;
    } catch (const logic_error &e) {
        cout << "logic " << e.what() << endl;
    }
    return 0;
}
