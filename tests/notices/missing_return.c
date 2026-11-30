#include <stdio.h>
int sign(int x) {
    if (x > 0) {
        return 1;
    } else if (x < 0) {
        return -1;
    }
}
int ok(int x) {
    if (x > 0) {
        return 1;
    } else {
        return 0;
    }
}
int loop(void) {
    while (1) {
        return 2;
    }
}
int sw(int x) {
    switch (x) {
    case 0:
        return 0;
    default:
        return 1;
    }
}
int main(void) {
    printf("%d %d %d %d\n", sign(5), ok(1), loop(), sw(0));
    return 0;
}
