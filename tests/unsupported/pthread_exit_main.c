// スレッドの段階 3（ADR-048 の追記）：main の中の pthread_exit（ほかのスレッドを待ってから終わる）はまだ
#include <stdio.h>
#include <pthread.h>
void *work(void *arg) {
    printf("work\n");
    return arg;
}
int main(void) {
    pthread_t t;
    pthread_create(&t, NULL, work, NULL);
    pthread_exit(NULL);
}
