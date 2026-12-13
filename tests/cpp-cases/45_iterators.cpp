// イテレーター（ADR-038）：vector・string・map・set のイテレーターを変数に入れて使う。<algorithm>・<iterator> の関数
#include <iostream>
#include <vector>
#include <string>
#include <map>
#include <set>
#include <algorithm>
#include <iterator>
using namespace std;
struct P {
    int x;
    int y;
};
struct ByLen {
    bool operator()(const string &a, const string &b) const {
        return a.size() < b.size();
    }
};
int sumRange(vector<int>::const_iterator first, vector<int>::const_iterator last) {
    int s = 0;
    for (auto it = first; it != last; ++it) {
        s += *it;
    }
    return s;
}
int main() {
    vector<int> v = {4, 7, 1, 7, 9, 2};
    for (auto it = v.begin(); it != v.end(); ++it) {
        *it = *it * 2;
    }
    vector<int>::iterator mid = v.begin() + 2;
    mid += 1;
    int d = mid - v.begin();
    cout << *mid << " " << mid[1] << " " << d << endl;
    cout << sumRange(v.cbegin(), v.cend()) << " " << sumRange(v.begin() + 1, v.begin() + 3) << endl;
    auto f = find(v.begin(), v.end(), 14);
    int pos = distance(v.begin(), f);
    int c = count(v.begin(), v.end(), 14);
    cout << pos << " " << c << " " << *max_element(v.begin(), v.end()) << " " << *min_element(v.begin(), v.end()) << endl;
    v.erase(v.begin() + 1);
    v.insert(v.begin(), 3);
    for (auto it = v.begin(); it != v.end();) {
        if (*it % 4 == 0) {
            it = v.erase(it);
        } else {
            ++it;
        }
    }
    sort(v.begin(), v.end());
    auto lb = lower_bound(v.begin(), v.end(), 10);
    cout << (lb - v.begin()) << " " << binary_search(v.begin(), v.end(), 14) << " " << v.size() << endl;
    vector<int> w;
    w.reserve(4);
    w.push_back(5);
    auto wi = w.begin();
    w.push_back(6);
    cout << *wi << " " << w.capacity() << endl;
    vector<int> g = {1, 2, 3, 4};
    g.push_back(5);
    cout << g.capacity() << endl;
    vector<P> ps = {{1, 2}, {3, 4}};
    auto pi = ps.begin();
    pi->y = 10;
    ++pi;
    pi->x = pi->x + 5;
    cout << ps[0].y << " " << ps[1].x << endl;
    string s = "hello";
    auto sc = s.begin();
    *sc = 'j';
    auto se = prev(s.end());
    *se = 'y';
    reverse(s.begin() + 1, s.end() - 1);
    cout << s << endl;
    map<string, int> m = {{"b", 2}, {"a", 1}, {"d", 4}};
    for (auto it = m.begin(); it != m.end(); ++it) {
        it->second = it->second * 10;
    }
    auto mf = m.find("b");
    if (mf != m.end()) {
        cout << mf->first << " " << mf->second << endl;
    }
    auto ml = m.lower_bound("c");
    auto mn = m.erase(m.begin());
    cout << ml->first << " " << mn->first << " " << m.size() << endl;
    set<int> st = {5, 1, 9, 3, 6};
    auto si = st.find(9);
    auto su = st.upper_bound(3);
    cout << *si << " " << *su << endl;
    for (auto it = st.begin(); it != st.end();) {
        if (*it % 3 == 0) {
            it = st.erase(it);
        } else {
            ++it;
        }
    }
    auto last = prev(st.end());
    cout << *st.begin() << " " << *last << " " << st.size() << endl;
    vector<int> r = {1, 2, 3, 4, 5};
    auto rn = r.erase(r.begin() + 1, r.begin() + 3);
    cout << *rn << " " << r.size() << endl;
    vector<string> names = {"cat", "ant", "bee"};
    auto nf = find(names.begin(), names.end(), "bee");
    cout << (nf - names.begin()) << endl;
    vector<pair<int, int>> pairs = {{1, 2}, {3, 4}, {1, 2}};
    int pc = count(pairs.begin(), pairs.end(), make_pair(1, 2));
    cout << pc << endl;
    set<string, ByLen> bl = {"ab", "abcd", "x"};
    auto bf = bl.find("zz");
    auto bb = bl.lower_bound("abc");
    auto bu = bl.upper_bound("ab");
    cout << *bf << " " << *bb << " " << *bu << endl;
    string t = "dcba";
    sort(t.begin(), t.end());
    cout << t << endl;
    int a[] = {5, 3, 8};
    int *ap = find(a, a + 3, 8);
    long ad = distance(a, ap);
    long md = distance(m.begin(), m.end());
    cout << ad << " " << md << endl;
    return 0;
}
