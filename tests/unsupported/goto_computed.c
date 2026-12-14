// ラベルと goto（ADR-049 ★4 案 a）：計算した飛ぶ先への goto（goto *p;。GNU の拡張）はまだ
#include <stdio.h>
int main(void) {
    static void *next[] = {&&one, &&two};
    int i = 0;
    goto *next[i];
one:
    printf("one\n");
two:
    printf("two\n");
    return 0;
}
