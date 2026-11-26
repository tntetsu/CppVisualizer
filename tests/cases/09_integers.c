#include <stdio.h>
#include <limits.h>

int main(void) {
    unsigned int u = 0;
    u = u - 1;
    printf("%u %x %X %o\n", u, u, 255u, 8u);
    printf("%d %d\n", INT_MAX, INT_MIN);
    long big = 1L << 40;
    printf("%ld\n", big);
    long long ll = 9000000000000000000LL;
    printf("%lld\n", ll);
    unsigned char uc = 300;
    char sc = 200;
    printf("%d %d\n", uc, sc);
    short sh = 70000;
    printf("%d\n", sh);
    printf("%d %d %d\n", 7 & 3, 7 | 8, 7 ^ 2);
    printf("%d %d %d\n", ~0, 1 << 4, -16 >> 2);
    printf("%d %d\n", (int)3.99, (int)-3.99);
    printf("%zu %zu %zu %zu %zu %zu\n", sizeof(char), sizeof(short), sizeof(int), sizeof(long), sizeof(double), sizeof(int *));
    unsigned x = 3000000000u;
    printf("%u %d\n", x, (int)x);
    printf("%d\n", -7 / 2 * 2);
    int neg = -1;
    printf("%d\n", neg < 1u);
    printf("%lu\n", sizeof(int) * 3);
    printf("%#x %#o %+d % d %05d %-5d|\n", 255, 8, 5, 5, 42, 42);
    return 0;
}
