// const の参照を返す operator* の結果に代入する（ADR-039）
struct Iter {
    int v = 1;
    const int &operator*() const { return v; }
};
int main() {
    Iter it;
    *it = 5;
    return 0;
}
