#include <stdio.h>
#include <stdarg.h>

// 可変長引数の関数（<stdarg.h>。ADR-031）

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
    va_list ap;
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

void show(const char *types, ...) {
    va_list ap;
    va_start(ap, types);
    for (int i = 0; types[i] != '\0'; i++) {
        if (types[i] == 'i') {
            int x = va_arg(ap, int);
            printf("int %d\n", x);
        } else if (types[i] == 'd') {
            double d = va_arg(ap, double);
            printf("double %.2f\n", d);
        } else if (types[i] == 's') {
            char *s = va_arg(ap, char *);
            printf("string %s\n", s);
        } else if (types[i] == 'c') {
            int c = va_arg(ap, int);
            printf("char %c\n", c);
        } else if (types[i] == 'l') {
            long l = va_arg(ap, long);
            printf("long %ld\n", l);
        } else if (types[i] == 'u') {
            unsigned u = va_arg(ap, unsigned);
            printf("unsigned %u\n", u);
        } else if (types[i] == 'p') {
            int *p = va_arg(ap, int *);
            printf("pointer %d\n", *p);
        }
    }
    va_end(ap);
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

int countUntilZero(int first, ...) {
    va_list ap;
    va_start(ap, first);
    int count = 0;
    int x = first;
    while (x != 0) {
        count++;
        x = va_arg(ap, int);
    }
    va_end(ap);
    return count;
}

int twice(int n, ...) {
    va_list ap;
    va_start(ap, n);
    int a = va_arg(ap, int);
    va_end(ap);
    va_start(ap, n);
    int b = va_arg(ap, int);
    va_end(ap);
    return a + b;
}

int main(void) {
    float f = 1.5f;
    char c = 'z';
    short sh = 7;
    unsigned char uc = 200;
    int k = 11;
    printf("%d\n", sum(3, 1, 2, 3));
    printf("%d\n", sum(0));
    printf("%.3f\n", average(3, 1.0, 2.5, f));
    printf("%.3f\n", average(0));
    show("idscl", 42, 3.14159, "hello", c, 123456789012L);
    show("iiu", sh, uc, 4000000000u);
    show("p", &k);
    printf("%d\n", maxAndFirst(4, 3, 9, 2, 5));
    int (*fp)(int, ...) = maxAndFirst;
    printf("%d\n", fp(2, -1, -5));
    printf("%d\n", countUntilZero(5, 4, 3, 0));
    printf("%d\n", twice(1, 21));
    return 0;
}
