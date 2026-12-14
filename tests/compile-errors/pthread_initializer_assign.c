// スレッドの段階 3（ADR-048 の追記）：PTHREAD_MUTEX_INITIALIZER は宣言の初期化にだけ使える
#include <pthread.h>
pthread_mutex_t m;
int main(void) {
    m = PTHREAD_MUTEX_INITIALIZER;
    return 0;
}
