// スレッドの段階 3（ADR-048 の追記 ★13）：atomic_int は <stdatomic.h> が定める
#include <stdio.h>
atomic_int n;
int main(void) {
    return 0;
}
