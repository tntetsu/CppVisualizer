// ラベルと goto（ADR-049）：入れ子のループを一度に抜ける・やり直しに戻る・前へ飛ぶ
#include <stdio.h>

int find(int a[3][3], int key) {
    int r = -1;
    for (int i = 0; i < 3; i++) {
        for (int j = 0; j < 3; j++) {
            if (a[i][j] == key) {
                r = i * 3 + j;
                goto found;
            }
        }
    }
    printf("none %d\n", key);
    return r;
found:
    printf("found %d at %d\n", key, r);
    return r;
}

int main(void) {
    int a[3][3] = {{1, 2, 3}, {4, 5, 6}, {7, 8, 9}};
    int x = find(a, 5);
    int y = find(a, 10);
    int n = 0;
again:
    n++;
    if (n < 4) {
        goto again;
    }
    int s = 0;
    for (int k = 0; k < 10; k++) {
        if (k == 3) {
            continue;
        }
        if (k == 6) {
            goto out;
        }
        s += k;
    }
out:
    printf("%d %d %d %d\n", x, y, n, s);
    return 0;
}
