// ラベルと goto（ADR-049 ★4 案 a）：使わないラベルは gcc -Wall と同じ注意（-Wunused-label）
#include <stdio.h>
int main(void) {
    int n = 0;
again:
    n++;
    printf("%d\n", n);
unused:
    return 0;
}
