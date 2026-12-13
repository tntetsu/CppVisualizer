// auto の戻り値（ADR-039）：本体より前で呼ぶ（戻り値の型が決まっていない）
auto twice(int x);
int main() {
    return twice(2);
}
auto twice(int x) {
    return x * 2;
}
