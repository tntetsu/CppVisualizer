#include <stdio.h>
int main(void) {
    int x = 0;
    if (x > 1)
        printf("a\n");
        printf("b\n");
    if (x > 1);
        printf("c\n");
    while (x < 3)
        x++;
        printf("d\n");
    for (int i = 0; i < 2; i++)
        x++;
    printf("e\n");
    if (x) printf("f\n"); printf("g\n");
    if (x)
        x = 1;
    else
        x = 2;
        x = 3;
    return 0;
}
