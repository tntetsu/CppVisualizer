// auto の戻り値（ADR-039）：return によって型が違う
auto pick(int n) {
    if (n > 0) {
        return 1;
    }
    return 2.5;
}
int main() {
    return pick(1);
}
