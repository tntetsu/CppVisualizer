// スレッドの段階 3（ADR-048 の追記）：pthread_create に渡す関数は void *f(void *)
#include <pthread.h>
void work(void *arg) {
    (void)arg;
}
int main(void) {
    pthread_t t;
    pthread_create(&t, NULL, work, NULL);
    pthread_join(t, NULL);
    return 0;
}
