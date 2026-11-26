#include <stdio.h>

int fib(int n) {
    if (n < 2) return n;
    return fib(n - 1) + fib(n - 2);
}

long fact(int n) {
    return n <= 1 ? 1 : n * fact(n - 1);
}

void hanoi(int n, char from, char to, char via) {
    if (n == 0) return;
    hanoi(n - 1, from, via, to);
    printf("%d: %c -> %c\n", n, from, to);
    hanoi(n - 1, via, to, from);
}

int gcd(int a, int b) {
    return b == 0 ? a : gcd(b, a % b);
}

int main(void) {
    for (int i = 0; i < 10; i++) {
        printf("%d ", fib(i));
    }
    printf("\n%ld\n", fact(20));
    hanoi(3, 'A', 'C', 'B');
    printf("%d\n", gcd(48, 18));
    return 0;
}
