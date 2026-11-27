// 入力欄に数をいくつか書いてから Run してください（例：3 8 5）。
// scanf で 1 つずつ読み、合計と最大値を求めます。

#include <stdio.h>
#include <limits.h>

int main(void) {
    int count = 0;
    int sum = 0;
    int max = INT_MIN;
    int x;
    while (scanf("%d", &x) == 1) {
        count++;
        sum += x;
        if (x > max) {
            max = x;
        }
    }
    if (count == 0) {
        printf("no input\n");
        return 0;
    }
    printf("count: %d\n", count);
    printf("sum: %d\n", sum);
    printf("max: %d\n", max);
    return 0;
}
