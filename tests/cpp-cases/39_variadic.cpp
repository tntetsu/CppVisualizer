#include <iostream>
#include <cstdarg>
#include <string>
using namespace std;

// 可変長引数の関数（<cstdarg>。ADR-032）

int sum(int n, ...) {
    va_list ap;
    va_start(ap, n);
    int s = 0;
    for (int i = 0; i < n; i++) {
        s += va_arg(ap, int);
    }
    va_end(ap);
    return s;
}

double average(int n, ...) {
    std::va_list ap;
    va_start(ap, n);
    double s = 0;
    for (int i = 0; i < n; i++) {
        s += va_arg(ap, double);
    }
    va_end(ap);
    if (n == 0) {
        return 0;
    }
    return s / n;
}

string join(const char *first, ...) {
    va_list ap;
    va_start(ap, first);
    string r = first;
    const char *p = va_arg(ap, const char *);
    while (p != nullptr) {
        r += ", ";
        r += p;
        p = va_arg(ap, const char *);
    }
    va_end(ap);
    return r;
}

int maxAndFirst(int n, ...) {
    va_list ap;
    va_list bp;
    va_start(ap, n);
    va_copy(bp, ap);
    int m = va_arg(ap, int);
    for (int i = 1; i < n; i++) {
        int x = va_arg(ap, int);
        if (x > m) {
            m = x;
        }
    }
    int first = va_arg(bp, int);
    va_end(bp);
    va_end(ap);
    return m * 100 + first;
}

int countFlags(int n, ...) {
    va_list ap;
    va_start(ap, n);
    int c = 0;
    for (int i = 0; i < n; i++) {
        if (va_arg(ap, int)) {
            c++;
        }
    }
    va_end(ap);
    return c;
}

int ignoreAll(...) {
    return 42;
}

int main() {
    cout << sum(3, 10, 20, 30) << endl;
    cout << sum(0) << endl;
    cout << average(2, 1.5, 2.5) << endl;
    float f = 0.5f;
    cout << average(2, f, 3.0) << endl;
    cout << join("a", "b", "c", nullptr) << endl;
    cout << maxAndFirst(4, 3, 9, 2, 7) << endl;
    bool t = true;
    char ch = 'x';
    int k = 0;
    int &r = k;
    cout << countFlags(4, t, ch, r, false) << endl;
    cout << ignoreAll(1, 2.0, "three") << endl;
    return 0;
}
