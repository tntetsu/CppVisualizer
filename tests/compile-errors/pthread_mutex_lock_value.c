// スレッドの段階 3（ADR-048 の追記）：pthread_mutex_lock には mutex のアドレス（&m）を渡す
#include <pthread.h>
pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;
int main(void) {
    pthread_mutex_lock(m);
    return 0;
}
