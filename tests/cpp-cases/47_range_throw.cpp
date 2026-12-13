// 範囲 for の operator++ が投げた例外を外で捕まえる・式の中のクラスの中のクラスの名前（Range::Iter{3}）（ADR-039）
#include <iostream>
using namespace std;
struct Range {
    struct Iter {
        int cur;
        int operator*() const { return cur; }
        Iter &operator++() {
            if (cur == 2) throw 7;
            ++cur;
            return *this;
        }
        bool operator!=(const Iter &o) const { return cur != o.cur; }
    };
    Iter begin() const { return Iter{0}; }
    Iter end() const { return Iter{5}; }
};
int main() {
    auto it = Range::Iter{3};
    cout << *it << endl;
    try {
        for (int x : Range()) {
            cout << x << " ";
        }
    } catch (int e) {
        cout << "caught " << e << endl;
    }
    return 0;
}
