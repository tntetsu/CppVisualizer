#include <stdio.h>
#include <stdbool.h>
#include <pthread.h>

pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;   // buf・count・done を守る鍵
pthread_cond_t cv = PTHREAD_COND_INITIALIZER;    // 「buf に何か入った」と知らせる合図
int buf[3];
int count = 0;
bool done = false;

// 作る側：1〜3 を buf に入れて、そのたびに合図する
void *producer(void *arg) {
    for (int i = 1; i <= 3; i++) {
        pthread_mutex_lock(&m);
        buf[count] = i;
        count++;
        pthread_cond_signal(&cv);   // 待っている consumer を 1 つ起こす
        pthread_mutex_unlock(&m);
    }
    pthread_mutex_lock(&m);
    done = true;
    pthread_cond_signal(&cv);
    pthread_mutex_unlock(&m);
    return arg;
}

// 使う側：buf が空のあいだは待つ（pthread_cond_wait は鍵を外して眠り、起きたら鍵をかけ直す）
void *consumer(void *arg) {
    int taken = 0;
    while (true) {
        pthread_mutex_lock(&m);
        while (taken == count && !done) {
            pthread_cond_wait(&cv, &m);   // 起きたら、もう一度条件を確かめる
        }
        if (taken == count) {
            pthread_mutex_unlock(&m);
            break;                        // もう来ない
        }
        int x = buf[taken];
        taken++;
        pthread_mutex_unlock(&m);
        printf("got %d\n", x);
    }
    return arg;
}

int main(void) {
    pthread_t c, p;
    pthread_create(&c, NULL, consumer, NULL);
    pthread_create(&p, NULL, producer, NULL);
    pthread_join(p, NULL);
    pthread_join(c, NULL);
    printf("done\n");
    return 0;
}
