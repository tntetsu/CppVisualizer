#include <stdio.h>
#define TRUE 1
#define FALSE 0
#define D(x) (x + 1)
#define MAX(a, b) ((a) > (b) ? (a) : (b))
#define SQ(x) ((x) * (x))
#define N 3
int first(const char *const *names) {
    return names[0][0];
}
int main(void) {
    int a = 5;
    int b = 3;
    int r = ~a;
    int masked = a & ~b;
    int ok = TRUE;
    const char *const names[] = {"xy", "z"};
    if (ok != FALSE) {
        printf("yes\n");
    }
    printf("%d %d\n", r, masked);
    printf("%d\n", first(names));
    printf("%d\n", D(D(1)));
    printf("%d\n", MAX(MAX(1, N), MAX(SQ(2), D(N))));
    printf("%d\n", SQ(SQ(SQ(2))) + D(SQ(D(N))));
    printf("\u00e9\u3042\n");
    return 0;
}
