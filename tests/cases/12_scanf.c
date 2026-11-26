#include <stdio.h>

int main(void) {
    int n;
    scanf("%d", &n);
    int sum = 0;
    for (int i = 0; i < n; i++) {
        int x;
        scanf("%d", &x);
        sum += x;
    }
    double d;
    char name[16];
    scanf("%lf %s", &d, name);
    printf("%d %.2f %s\n", sum, d, name);
    int r = scanf("%d", &n);
    printf("%d\n", r);
    return 0;
}
