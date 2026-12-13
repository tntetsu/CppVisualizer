// void の関数の結果を値として使う（ADR-039 で見つけた）
void f() {
}
int main() {
    int x = f();
    return x;
}
