// スレッドの段階 3（ADR-048 の追記 ★13）：memory_order を指定する _explicit の関数は扱わない
#include <stdio.h>
#include <stdatomic.h>
atomic_int n;
int main(void) {
    atomic_store_explicit(&n, 1, memory_order_relaxed);
    printf("%d\n", atomic_load_explicit(&n, memory_order_relaxed));
    return 0;
}
