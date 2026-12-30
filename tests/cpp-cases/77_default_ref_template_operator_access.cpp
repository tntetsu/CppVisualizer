#include <iostream>
#include <string>
#include <vector>
const std::string D = "def";
int total = 10;
void put(int x, std::ostream& o = std::cout) {
    o << x << std::endl;
}
void show(const std::string& d = D, const int& n = 5) {
    std::cout << d << " " << n << std::endl;
}
void add(int x, int& t = total) {
    t += x;
}
template <typename T>
std::ostream &operator<<(std::ostream &os, const std::vector<T> &v) {
    for (int i = 0; i < (int)v.size(); i++) {
        os << v[i] << " ";
    }
    return os;
}
template <typename T>
struct Box {
    T value;
};
template <typename T>
bool operator==(const Box<T> &a, const Box<T> &b) {
    return a.value == b.value;
}
class N {
public:
    int id = 4;
    void s(int a) { std::cout << a << std::endl; s(a, 2); }
private:
    void s(int a, int b) { std::cout << a + b << std::endl; }
};
int main() {
    int mine = 0;
    put(1);
    put(2, std::cout);
    show();
    show("abc");
    show("b", 7);
    add(1);
    add(2, mine);
    std::cout << total << " " << mine << std::endl;
    std::vector<int> v = {1, 2, 3};
    std::vector<std::string> w = {"a", "b"};
    std::cout << v << std::endl;
    std::cout << w << "| " << v << std::endl;
    Box<int> x = {1};
    Box<int> y = {1};
    std::cout << (x == y) << std::endl;
    N n;
    n.s(1);
    return 0;
}
