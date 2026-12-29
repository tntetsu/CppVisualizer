/* 台帳 XR-070：<stdbool.h> を読み込まないときの bool・true・false は普通の名前（C17） */
#include <stdio.h>

typedef int bool;

enum { false, true };

bool is_even(bool flag, int n) {
    bool r = false;
    if (n % 2 == 0) {
        r = flag;
    }
    return r;
}

int main(void) {
    bool b = true;
    bool marks[3] = {false, true, false};
    bool *p = &b;
    int count = 0;
    for (int i = 0; i < 3; i++) {
        marks[i] = is_even(b, i);
        count += marks[i];
    }
    *p = (bool)3 + count;
    printf("%d %d %d\n", b, count, (int)sizeof(bool));
    return 0;
}
