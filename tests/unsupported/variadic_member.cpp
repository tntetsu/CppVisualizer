// C++ の可変長引数（ADR-032）：メンバー関数に ... を書くのはまだ
struct A {
    int f(int n, ...) {
        return n;
    }
};
int main() {
    A a;
    return a.f(1, 2);
}
