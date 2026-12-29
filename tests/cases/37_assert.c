/* assert（ADR-051）：成り立つ条件は何もしない。数・ポインタ・式を条件にできる */
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>

int half(int n) {
    assert(n % 2 == 0);
    return n / 2;
}

int sum(const int *a, int n) {
    assert(a != NULL && n > 0);
    int s = 0;
    for (int i = 0; i < n; i++) {
        assert(a[i] >= 0 && "negative");
        s += a[i];
    }
    return s;
}

int main(void) {
    int data[3] = {2, 4, 6};
    double ratio = 0.5;
    int *p = malloc(sizeof(int));
    assert(p);
    assert(ratio);
    *p = half(8);
    int total = sum(data, 3);
    assert(total == 12), printf("checked\n");
    printf("%d %d\n", *p, total);
    free(p);
    return 0;
}
