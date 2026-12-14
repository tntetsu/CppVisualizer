// スレッドの段階 3（ADR-048 の追記）：pthread_join には pthread_t の変数そのもの（& を付けない）を渡す
#include <pthread.h>
void *work(void *arg) {
    return arg;
}
int main(void) {
    pthread_t t;
    pthread_create(&t, NULL, work, NULL);
    pthread_join(&t, NULL);
    return 0;
}
