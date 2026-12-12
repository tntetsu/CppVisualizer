// C++ の可変長引数（ADR-032）：関数テンプレートに ... を書くのはまだ
template <class T>
T f(T a, ...) {
    return a;
}
int main() {
    return f(2, 3);
}
