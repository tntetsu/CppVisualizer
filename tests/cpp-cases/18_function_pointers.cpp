#include <iostream>
#include <cstdlib>
using namespace std;

int add(int a, int b) {
    return a + b;
}

int mul(int a, int b) {
    return a * b;
}

int twice(int x) {
    return x * 2;
}

double twice(double x) {
    return x * 2;
}

int cmp(const void *a, const void *b) {
    int x = *(const int *)a;
    int y = *(const int *)b;
    return (x > y) - (x < y);
}

int apply(int (*f)(int, int), int x, int y) {
    return f(x, y);
}

int main() {
    int (*f)(int, int) = add;
    cout << f(2, 3) << " " << apply(mul, 4, 5) << endl;
    int (*g)(int) = twice;
    double (*h)(double) = &twice;
    cout << g(3) << " " << h(1.5) << endl;
    auto k = mul;
    cout << k(6, 7) << endl;
    int a[6] = {4, 2, 6, 3, 1, 5};
    qsort(a, 6, sizeof(int), cmp);
    for (int x : a) {
        cout << x << " ";
    }
    cout << endl;
    if (f != nullptr && f != mul) {
        cout << "add" << endl;
    }
    return 0;
}
