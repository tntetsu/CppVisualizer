// スレッドの段階 3（ADR-048 の追記）：pthread_t と数の受け渡し（glibc でだけ動く書き方）はまだ
#include <pthread.h>
int main(void) {
    pthread_t t = 0;
    (void)t;
    return 0;
}
