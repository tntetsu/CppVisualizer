#include <stdio.h>
#include <pthread.h>

pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;   // 共有の変数 total を守る鍵
int total = 0;

struct range {
    int from;
    int to;
};

// それぞれのスレッドが、from から to までの和を total に足す（引数は void * で受け取る）
void *add_range(void *arg) {
    struct range *r = arg;
    int sum = 0;
    for (int i = r->from; i <= r->to; i++) {
        sum += i;
    }
    pthread_mutex_lock(&m);       // 鍵をかけてから total を書き換える
    total += sum;
    pthread_mutex_unlock(&m);     // 鍵を外す
    return NULL;
}

int main(void) {
    struct range ra = {1, 5};
    struct range rb = {6, 10};
    pthread_t a, b;
    pthread_create(&a, NULL, add_range, &ra);   // まだ動かない。main が止まる（join）と動き出す
    pthread_create(&b, NULL, add_range, &rb);
    pthread_join(a, NULL);                      // a が終わるのを待つ
    pthread_join(b, NULL);
    printf("total = %d\n", total);
    return 0;
}
