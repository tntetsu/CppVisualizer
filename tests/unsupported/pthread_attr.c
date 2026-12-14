// スレッドの段階 3（ADR-048 の追記）：属性（pthread_attr_t）はまだ
#include <pthread.h>
void *work(void *arg) {
    return arg;
}
int main(void) {
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_t t;
    pthread_create(&t, &attr, work, NULL);
    pthread_join(t, NULL);
    return 0;
}
