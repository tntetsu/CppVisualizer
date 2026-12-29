/* 台帳 XR-070：<stdbool.h> を読み込まなければ、bool は型の名前ではない（C17） */
#include <stdio.h>

int main(void) {
    bool b = 1;
    printf("%d\n", b);
    return 0;
}
