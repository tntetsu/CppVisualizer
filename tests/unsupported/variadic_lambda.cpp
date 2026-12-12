// C++ の可変長引数（ADR-032）：ラムダ式に ... を書くのはまだ
int main() {
    auto f = [](int n, ...) {
        return n;
    };
    return f(1, 2);
}
