/* assert（ADR-051）：NDEBUG を定義してから読み込むと、assert は何もしない（条件も評価しない） */
#include <stdio.h>
#define NDEBUG
#include <assert.h>

int main(void) {
    int n = 0;
    assert(n++ > 5);
    assert(n == 100);
    printf("%d\n", n);
    return 0;
}
