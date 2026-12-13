// 自分のクラスの範囲 for（ADR-039）：operator* が値を返すのに、書き換えられる参照で受け取る
struct Iter {
    int cur;
    int operator*() const {
        return cur;
    }
    Iter &operator++() {
        ++cur;
        return *this;
    }
    bool operator!=(const Iter &o) const {
        return cur != o.cur;
    }
};
struct Range {
    Iter begin() const {
        return Iter{0};
    }
    Iter end() const {
        return Iter{3};
    }
};
int main() {
    Range r;
    for (int &x : r) {
        x = 1;
    }
    return 0;
}
