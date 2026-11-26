#include <stdio.h>
#include <stdlib.h>

int main(void) {
    for (int i = 0; i < 5; i++) printf("%d\n", rand() % 100);
    srand(7);
    int a = rand();
    int b = rand();
    printf("%d %d\n", a, b);
    return 0;
}
