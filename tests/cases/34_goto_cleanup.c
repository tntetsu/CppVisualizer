// ラベルと goto（ADR-049）：途中で失敗したら、確保した領域を逆の順に片付ける（C の開発でよく使う形）
// （b は最初の goto より前に宣言する。宣言を飛び越える形は tests/goto.test.js。gdb との比べ方は、宣言の行を通った変数だけを見るので）
#include <stdio.h>
#include <stdlib.h>

int work(int fail_at) {
    int status = 1;
    int *b = NULL;
    int *a = malloc(3 * sizeof(int));
    if (a == NULL) {
        goto done;
    }
    if (fail_at == 1) {
        goto free_a;
    }
    b = malloc(3 * sizeof(int));
    if (b == NULL) {
        goto free_a;
    }
    a[0] = 10;
    b[0] = 20;
    if (fail_at == 2) {
        goto free_b;
    }
    printf("sum %d\n", a[0] + b[0]);
    status = 0;
free_b:
    free(b);
free_a:
    free(a);
done:
    return status;
}

int main(void) {
    int r0 = work(0);
    int r1 = work(1);
    int r2 = work(2);
    printf("%d %d %d\n", r0, r1, r2);
    return 0;
}
