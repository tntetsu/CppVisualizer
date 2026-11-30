#include <stdio.h>
int main(void) {
    int count[128] = {0};
    char c = 'a';
    count[c]++;
    printf("%d\n", count['a']);
    return 0;
}
