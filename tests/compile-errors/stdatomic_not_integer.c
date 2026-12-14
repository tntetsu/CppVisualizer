// スレッドの段階 3（ADR-048 の追記 ★13）：atomic_fetch_add などの足し引きは、整数の変数だけ（double・bool は gcc もエラー）
#include <stdatomic.h>
int main(void) {
    double d = 1.0;
    atomic_fetch_add(&d, 1);
    return (int)d;
}
