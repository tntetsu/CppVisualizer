// スレッドの段階 3（ADR-048 の追記）：条件変数で受け渡す（生産者と消費者。配列の輪の待ち行列）
// 和は消費者の変数で足し、pthread_join の戻り値で返す（main の変数をほかのスレッドが書くと、gdb で main が止まったときに
// 見える途中の値が本物の動く順で変わる）
#include <stdint.h>
#include <stdio.h>
#include <stdbool.h>
#include <pthread.h>

#define SIZE 2

int buf[SIZE];
int head = 0;
int len = 0;
bool done = false;
pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;
pthread_cond_t not_empty = PTHREAD_COND_INITIALIZER;
pthread_cond_t not_full = PTHREAD_COND_INITIALIZER;

void *producer(void *arg) {
    (void)arg;
    for (int i = 1; i <= 5; i++) {
        pthread_mutex_lock(&m);
        while (len == SIZE) {
            pthread_cond_wait(&not_full, &m);
        }
        buf[(head + len) % SIZE] = i * i;
        len++;
        pthread_cond_signal(&not_empty);
        pthread_mutex_unlock(&m);
    }
    pthread_mutex_lock(&m);
    done = true;
    pthread_cond_signal(&not_empty);
    pthread_mutex_unlock(&m);
    return NULL;
}

void *consumer(void *arg) {
    (void)arg;
    int sum = 0;
    for (;;) {
        pthread_mutex_lock(&m);
        while (len == 0 && !done) {
            pthread_cond_wait(&not_empty, &m);
        }
        if (len == 0) {
            pthread_mutex_unlock(&m);
            break;
        }
        int x = buf[head];
        head = (head + 1) % SIZE;
        len--;
        pthread_cond_signal(&not_full);
        pthread_mutex_unlock(&m);
        printf("got %d\n", x);
        sum += x;
    }
    return (void *)(intptr_t)sum;
}

int main(void) {
    pthread_t p, c;
    pthread_create(&c, NULL, consumer, NULL);
    pthread_create(&p, NULL, producer, NULL);
    pthread_join(p, NULL);
    void *r;
    pthread_join(c, &r);
    int sum = (int)(intptr_t)r;
    printf("sum = %d\n", sum);
    pthread_mutex_destroy(&m);
    pthread_cond_destroy(&not_empty);
    pthread_cond_destroy(&not_full);
    return 0;
}
