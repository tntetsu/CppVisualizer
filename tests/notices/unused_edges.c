#include <stdio.h>
struct P { int x; };
int main(void) {
    int a = 1;
    a++;
    int b = 1;
    b += 2;
    int c[3];
    c[0] = 1;
    int d = 1;
    int *pd = &d;
    int e = 5;
    int n = sizeof e;
    struct P s;
    s.x = 1;
    int f;
    f = 1;
    f = f + 1;
    int g = 0;
    for (g = 0; g < 1; g++) {
    }
    static int h = 0;
    int k = 1;
    (void)k;
    char buf[4] = "ab";
    int m = 0;
    scanf("%d", &m);
    printf("%d\n", n);
    return 0;
}
