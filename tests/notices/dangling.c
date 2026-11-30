#include <stdio.h>
int main(void) {
    int a = 1, b = 0;
    if (a)
        if (b)
            printf("x\n");
        else
            printf("y\n");
    return 0;
}
