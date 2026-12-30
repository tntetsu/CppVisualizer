#include <stdio.h>
int main(void) {
    printf("%d\n", __builtin_popcountll(7ULL));
    return 0;
}
