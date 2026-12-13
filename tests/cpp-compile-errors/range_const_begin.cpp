// 自分のクラスの範囲 for（ADR-039）：const の範囲に、const でない begin() しかない
struct Bag {
    int d[2] = {1, 2};
    int *begin() {
        return d;
    }
    int *end() {
        return d + 2;
    }
};
int main() {
    const Bag b;
    int s = 0;
    for (int x : b) {
        s += x;
    }
    return s;
}
