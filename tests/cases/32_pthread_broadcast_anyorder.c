// スレッドの段階 3（ADR-048 の追記）：pthread_cond_broadcast はみな起こす（起きたあとの順は本物では決まらない）
#include <stdio.h>
#include <stdint.h>
#include <stdbool.h>
#include <pthread.h>

bool go = false;
pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;
pthread_cond_t cv = PTHREAD_COND_INITIALIZER;

void *wait_go(void *arg) {
    int id = (int)(intptr_t)arg;
    pthread_mutex_lock(&m);
    while (!go) {
        pthread_cond_wait(&cv, &m);
    }
    pthread_mutex_unlock(&m);
    printf("woke %d\n", id);
    return NULL;
}

int main(void) {
    pthread_t ts[3];
    for (int i = 0; i < 3; i++) {
        pthread_create(&ts[i], NULL, wait_go, (void *)(intptr_t)i);
    }
    pthread_mutex_lock(&m);
    go = true;
    pthread_cond_broadcast(&cv);
    pthread_mutex_unlock(&m);
    for (int i = 0; i < 3; i++) {
        pthread_join(ts[i], NULL);
    }
    printf("all\n");
    return 0;
}
