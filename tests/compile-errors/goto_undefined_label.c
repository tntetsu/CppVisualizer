// ラベルと goto（ADR-049）：定めていないラベルへの goto は gcc と同じ文面で止める
#include <stdio.h>
int main(void) {
    int n = 0;
    if (n == 0) {
        goto finish;
    }
    printf("%d\n", n);
    return 0;
}
