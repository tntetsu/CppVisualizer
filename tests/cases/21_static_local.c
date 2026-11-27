#include <stdio.h>

int counter(void) {
    static int n = 10;
    n++;
    return n;
}

int *keep(int v) {
    static int box;
    box = v;
    return &box;
}

void tally(int kind) {
    switch (kind) {
    case 0: {
        static int zeros = 0;
        zeros++;
        printf("zeros %d\n", zeros);
        break;
    }
    default:
        printf("other\n");
    }
}

int sum_calls(int k) {
    static int calls[3];
    calls[k]++;
    return calls[0] + calls[1] + calls[2];
}

int main(void) {
    printf("%d\n", counter());
    printf("%d\n", counter());
    int *p = keep(5);
    printf("%d\n", *p);
    keep(7);
    printf("%d\n", *p);
    tally(0);
    tally(1);
    tally(0);
    printf("%d\n", sum_calls(0));
    printf("%d\n", sum_calls(2));
    printf("%d\n", sum_calls(2));
    return 0;
}
