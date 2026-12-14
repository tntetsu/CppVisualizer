// ラベルと goto（ADR-049 ★1 案 a）：外から、goto を含まないブロック（ループの本体）の中へ飛ぶのはまだ
#include <stdio.h>
int main(void) {
    int n = 1;
    goto inside;
    while (n < 10) {
        n *= 2;
inside:
        n++;
    }
    printf("%d\n", n);
    return 0;
}
