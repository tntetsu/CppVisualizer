#include <iostream>
#include <string>
#include <vector>
struct R { int n; const char *s; };
template <typename T>
void three(T a) {
    std::vector<T> v{a, a, a};
    std::cout << v.size() << v[2] << std::endl;
}
template <typename T>
void p(T x) {
    std::cout << x << std::endl;
}
int main() {
    std::vector<std::string> v {"a", "b", "c"};
    std::vector<std::vector<double>> c{ {1.0, 2.0, 3.0}, {4.0} };
    R r[] = { 1, "M", 2, "D" };
    std::string s = "hi";
    std::cout << v.size() << " " << v[1] << " " << c.size() << " " << c[0][2] << " " << c[1].size() << std::endl;
    three(2);
    three(std::string("x"));
    std::cout << r[1].n << r[1].s << std::endl;
    p<int>(3);
    p<std::string>(s);
    return 0;
}
