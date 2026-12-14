// スレッドの段階 3（ADR-048 の追記）：pthread_create・pthread_join（戻り値）・mutex・pthread_exit・trylock
#include <stdio.h>
#include <stdint.h>
#include <pthread.h>

int count = 0;
pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;

void *work(void *arg) {
    int id = (int)(intptr_t)arg;
    for (int i = 0; i < 200; i++) {
        pthread_mutex_lock(&m);
        count++;
        pthread_mutex_unlock(&m);
    }
    return (void *)(intptr_t)(id * 10);
}

void *early(void *arg) {
    int n = (int)(intptr_t)arg;
    if (n > 0) {
        pthread_exit((void *)(intptr_t)(n + 1));
    }
    return NULL;
}

int main(void) {
    pthread_t ts[3];
    for (int i = 0; i < 3; i++) {
        pthread_create(&ts[i], NULL, work, (void *)(intptr_t)(i + 1));
    }
    int total = 0;
    for (int i = 0; i < 3; i++) {
        void *ret;
        pthread_join(ts[i], &ret);
        total += (int)(intptr_t)ret;
    }
    printf("count = %d, total = %d\n", count, total);
    pthread_t e;
    void *r;
    pthread_create(&e, NULL, early, (void *)(intptr_t)41);
    pthread_join(e, &r);
    printf("early = %d\n", (int)(intptr_t)r);
    pthread_mutex_lock(&m);
    int busy = pthread_mutex_trylock(&m);
    pthread_mutex_unlock(&m);
    int got = pthread_mutex_trylock(&m);
    pthread_mutex_unlock(&m);
    printf("trylock: %d %d\n", busy, got);
    return 0;
}
