// 自分のクラスの範囲 for（ADR-039）：イテレーターのクラスに operator++ がない
struct Iter {
    int cur;
    int operator*() const {
        return cur;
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
    int s = 0;
    for (int x : r) {
        s += x;
    }
    return s;
}
