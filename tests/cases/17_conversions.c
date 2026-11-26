#include <stdio.h>

long neg(long x) {
    return -x;
}

void nothing(void) {
}

int main(void) {
    unsigned int u = 5;
    long l = -3;
    printf("%ld\n", u + l);
    unsigned long ul = 7;
    long long ll = -2;
    printf("%llu\n", ul + ll);
    long n1 = neg(5);
    long n2 = neg(-9);
    printf("%ld %ld\n", n1, n2);
    long big = 3;
    big = big << 40;
    printf("%ld %ld\n", big, big >> 38);
    unsigned int s = 1u << 31;
    printf("%u\n", s);
    double d = 2.75;
    long dl = (long)d;
    short sh = (short)-d;
    printf("%ld %d\n", dl, sh);
    void *vp = &u;
    unsigned int *up = vp;
    *up = 9;
    printf("%u\n", u);
    int *np = 0;
    printf("%d\n", np == NULL);
    float f = 1.5f;
    f++;
    double dd = 0.5;
    dd--;
    printf("%.2f %.2f\n", f, dd);
    _Bool b = 0;
    b++;
    printf("%d\n", b);
    nothing();
    char c = -1;
    unsigned char uc = c;
    printf("%d %d\n", c, uc);
    printf("%d\n", -l > 2 && !(u < 3));
    return 0;
}
