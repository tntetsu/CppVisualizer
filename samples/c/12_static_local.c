#include <stdio.h>

int total = 0;   // プログラムに 1 つだけ（どの関数からも見える）

int next_id(void) {
    static int count = 0;   // 呼び出しが終わっても残る（next_id の中だけで見える）
    count++;
    total++;
    return count;
}

int main(void) {
    int a = next_id();
    int b = next_id();
    int c = next_id();
    printf("%d %d %d\n", a, b, c);
    printf("total: %d\n", total);
    return 0;
}
