#include <stdio.h>

int main(void) {
    int a = 17, b = 5;
    printf("%d %d %d %d %d\n", a + b, a - b, a * b, a / b, a % b);
    printf("%d %d\n", -17 / 5, -17 % 5);
    printf("%d %d\n", 17 / -5, 17 % -5);
    double x = 17, y = 5;
    printf("%f %f\n", x / y, (double)a / b);
    printf("%d\n", a / b * b + a % b);
    char c = 'A';
    c = c + 2;
    printf("%c %d\n", c, c);
    int i = 10;
    i += 5; i -= 3; i *= 2; i /= 4; i %= 4;
    printf("%d\n", i);
    int j = 3;
    int k = j++;
    k += ++j;
    printf("%d %d\n", j, k);
    printf("%d %d %d\n", 1 < 2, 2 <= 1, 3 == 3);
    printf("%d %d %d\n", !0, !5, (1 && 0) || 1);
    return 0;
}
