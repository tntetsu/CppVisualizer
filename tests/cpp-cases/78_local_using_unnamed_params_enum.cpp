#include <iostream>
#include <string>
#include <vector>
#include <algorithm>
#include <iterator>
#include <math.h>
enum Color { RED, WHITE = 5, BLUE };
typedef double Real;
struct Pen {
    Color color;
    int width;
};
int size(const std::vector<int>&);
void put(std::string, int = 3);
int twice(int x, int k = 2);
int pick(int, int b, double) { return b; }
class C {
public:
    int base = 7;
    int add(int a, int b = 10);
    int get(int) { return base; }
};
int C::add(int a, int b) { return a + b; }
int size(const std::vector<int>& v) { return v.size(); }
void put(std::string s, int n) { std::cout << s << n << std::endl; }
Color next(Color c) {
    if (c == RED) return WHITE;
    return BLUE;
}
template <typename T>
T half(T x) {
    T two = T(2);
    return x / two + T(0.5);
}
void local() {
    using namespace std;
    vector<int> v = {3, 1, 2};
    sort(v.begin(), v.end());
    string s = "hi";
    cout << s << " " << v[0] << " " << max(v[1], v[2]) << endl;
}
int main() {
    std::vector<int> v = {4, 5, 6};
    std::string a = "x";
    std::string b = "y";
    Color c = RED;
    Pen pen = {BLUE, 2};
    std::vector<Color> colors = {RED, WHITE};
    C obj;
    int n = 300;
    local();
    put("a");
    std::cout << pick(1, 2, 3.0) << size(v) << obj.get(0) << obj.add(1) << obj.add(1, 2) << twice(4) << twice(4, 3) << std::endl;
    c = next(c);
    for (Color k : colors) std::cout << k << " ";
    std::cout << c << " " << pen.color << " " << static_cast<int>(next(c)) << std::endl;
    std::cout << half(3.0) << " " << half(7) << " " << Real(n) / 7 << std::endl;
    sort(v.begin(), v.end());
    swap(a, b);
    std::cout << distance(v.begin(), v.end()) << v[0] << a << std::endl;
    std::cout << asin(1.0) << " " << std::hypot(3.0, 4.0) << std::endl;
    return 0;
}
int twice(int x, int k) { return x * k; }
