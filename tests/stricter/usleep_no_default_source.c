// スレッドの段階 3（ADR-048 の追記 ★12）：-std=c17 の usleep は、最初の #include の前に #define _DEFAULT_SOURCE を書いたときだけ
#include <unistd.h>
int main(void) {
    usleep(1000);
    return 0;
}
