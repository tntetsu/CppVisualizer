// ラベルと goto（ADR-049）：同じ名前のラベルが 2 つあるのは gcc と同じ文面で止める
#include <stdio.h>
int main(void) {
    int n = 0;
again:
    n++;
    if (n < 3) {
        goto again;
    }
again:
    printf("%d\n", n);
    return 0;
}
