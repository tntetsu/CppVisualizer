// const の参照を返すメンバー関数の結果に代入する（ADR-039 で見つけた）
struct Box {
    int v = 1;
    const int &get() const {
        return v;
    }
};
int main() {
    Box b;
    b.get() = 3;
    return b.v;
}
