// スレッドの段階 3（ADR-048 の追記）：pthread_mutex_t を写すこと（POSIX が決めていない）はまだ
#include <pthread.h>
pthread_mutex_t a = PTHREAD_MUTEX_INITIALIZER;
int main(void) {
    pthread_mutex_t b = a;
    pthread_mutex_lock(&b);
    pthread_mutex_unlock(&b);
    return 0;
}
