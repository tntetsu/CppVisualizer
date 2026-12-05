#include <stdio.h>

int main(void) {
    const int primes[3] = {2, 3, 5};
    int *p = primes;
    printf("%d\n", p[1]);
    return 0;
}
