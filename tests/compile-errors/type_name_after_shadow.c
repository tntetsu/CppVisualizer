/* 台帳 XR-070：型と同じ名前の変数を宣言したあとは、そのブロックでは名前は変数（型としては使えない） */
#include <stdio.h>

typedef int len;

int main(void) {
    len len = 3;
    len x = 2;
    printf("%d\n", len + x);
    return 0;
}
