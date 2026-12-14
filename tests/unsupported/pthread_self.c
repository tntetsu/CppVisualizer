// スレッドの段階 3（ADR-048 の追記）：pthread_self・pthread_equal はまだ
#include <stdio.h>
#include <pthread.h>
int main(void) {
    pthread_t me = pthread_self();
    printf("%d\n", pthread_equal(me, me) != 0);
    return 0;
}
