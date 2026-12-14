// スレッドの段階 3（ADR-048 の追記 ★13）：atomic_load などには、変数のアドレス &n を渡す
#include <stdatomic.h>
int n;
int main(void) {
    int x = atomic_load(n);
    return x;
}
