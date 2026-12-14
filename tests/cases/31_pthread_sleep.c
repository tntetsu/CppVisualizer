// スレッドの段階 3（ADR-048 の追記 ★12）：usleep（_DEFAULT_SOURCE）・sleep で待つ順と、pthread_detach
#define _DEFAULT_SOURCE
#include <stdio.h>
#include <unistd.h>
#include <pthread.h>

void *slow(void *arg) {
    (void)arg;
    usleep(60000);
    printf("slow\n");
    return NULL;
}

void *fast(void *arg) {
    (void)arg;
    usleep(20000);
    printf("fast\n");
    return NULL;
}

int main(void) {
    pthread_t a, b, c;
    pthread_create(&a, NULL, slow, NULL);
    pthread_create(&b, NULL, fast, NULL);
    pthread_create(&c, NULL, fast, NULL);
    pthread_detach(c);
    sleep(0);
    printf("main\n");
    pthread_join(a, NULL);
    pthread_join(b, NULL);
    printf("end\n");
    return 0;
}
