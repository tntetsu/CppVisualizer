#include <stdio.h>
#include <stdlib.h>

int check(int x) {
    if (x > 2) {
        printf("too big\n");
        exit(3);
    }
    return x;
}

int main(void) {
    for (int i = 0; i < 5; i++) printf("%d\n", check(i));
    return 0;
}
