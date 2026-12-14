// スレッドの段階 3（ADR-048 の追記 ★13）：<stdatomic.h> の atomic_int・_Atomic と、ひとまとまりの関数
#include <stdio.h>
#include <stdbool.h>
#include <stdatomic.h>
#include <pthread.h>

atomic_int hits = 0;
_Atomic long total = 0;
atomic_bool ready = false;

void *work(void *arg) {
    int step = *(int *)arg;
    for (int i = 0; i < 100; i++) {
        hits++;
        atomic_fetch_add(&total, step);
    }
    atomic_store(&ready, true);
    return NULL;
}

int main(void) {
    int s1 = 1;
    int s2 = 3;
    pthread_t a, b;
    pthread_create(&a, NULL, work, &s1);
    pthread_create(&b, NULL, work, &s2);
    pthread_join(a, NULL);
    pthread_join(b, NULL);
    int old = atomic_exchange(&hits, 0);
    long t = atomic_load(&total);
    atomic_fetch_sub(&total, 100);
    int r = (int)atomic_load(&ready);
    int h = atomic_load(&hits);
    printf("%d %ld %ld %d %d\n", old, t, (long)total, r, h);
    return 0;
}
