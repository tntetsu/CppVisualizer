// 自分のクラスの範囲 for（ADR-039）：ふつうの関数の begin(r)・end(r) はまだ
struct Bag {
    int d[2] = {1, 2};
};
int *begin(Bag &b) {
    return b.d;
}
int *end(Bag &b) {
    return b.d + 2;
}
int main() {
    Bag b;
    int s = 0;
    for (int x : b) {
        s += x;
    }
    return s;
}
