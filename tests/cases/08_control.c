#include <stdio.h>

int main(void) {
    for (int i = 0; i < 6; i++) {
        switch (i) {
            case 0: printf("zero "); break;
            case 1:
            case 2: printf("small "); break;
            case 3: printf("three ");
            case 4: printf("fall "); break;
            default: printf("other ");
        }
    }
    printf("\n");
    int n = 0;
    do { n += 3; } while (n < 10);
    printf("%d\n", n);
    int s = 0;
    for (int i = 0; i < 20; i++) {
        if (i % 2) continue;
        if (i > 12) break;
        s += i;
    }
    printf("%d\n", s);
    int i, j;
    for (i = 0, j = 10; i < j; i += 2, j -= 3) ;
    printf("%d %d\n", i, j);
    int x = 5;
    int y = x > 3 ? x * 2 : -x;
    printf("%d\n", y);
    while (1) {
        x--;
        if (x < 0) break;
    }
    printf("%d\n", x);
    {
        int x = 100;
        printf("%d\n", x);
    }
    printf("%d\n", x);
    return 0;
}
