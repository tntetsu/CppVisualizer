/* 文字コードで書く文字（ADR-054）：C では、基本の文字（A など）を文字コードで書けない */
#include <stdio.h>

int main(void) {
    printf("\u0041\n");
    return 0;
}
