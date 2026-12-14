// ラベルと goto（ADR-049 ★4 案 a）：ラベルのアドレス &&名前（GNU の拡張）はまだ
#include <stdio.h>
int main(void) {
    void *p = &&done;
    printf("%d\n", p != NULL);
done:
    return 0;
}
