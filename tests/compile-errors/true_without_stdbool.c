/* 台帳 XR-070：<stdbool.h> を読み込まなければ、true は宣言していない名前（C17） */
#include <stdio.h>

int main(void) {
    int b = true;
    printf("%d\n", b);
    return 0;
}
