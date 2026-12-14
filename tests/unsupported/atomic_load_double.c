// スレッドの段階 3（ADR-048 の追記 ★13）：整数でない値の atomic_load・atomic_store などはまだ（gcc は通す）
#include <stdatomic.h>
#include <stdio.h>
int main(void) {
    double d = 1.5;
    atomic_store(&d, 2.5);
    printf("%.1f\n", atomic_load(&d));
    return 0;
}
