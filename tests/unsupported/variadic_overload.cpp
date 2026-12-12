// C++ の可変長引数（ADR-032）：可変長引数の関数と同じ名前の関数を並べるのはまだ
int f(int n, ...) {
    return n;
}
int f(int a, int b) {
    return a + b;
}
int main() {
    return f(1, 2) + f(1, 2, 3);
}
