// size_t・ptrdiff_t・<stdint.h> の固定幅の整数（ADR-041）
#include <stdio.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>

size_t count_char(const char *s, char c) {
    size_t n = 0;
    for (size_t i = 0; i < strlen(s); i++) {
        if (s[i] == c) {
            n++;
        }
    }
    return n;
}

int main(void) {
    int a[5] = {1, 2, 3, 4, 5};
    size_t len = sizeof(a) / sizeof(a[0]);
    int *p = &a[4];
    int *q = &a[1];
    ptrdiff_t d = p - q;
    uint8_t u8 = 250;
    u8 += 10;
    int16_t s16 = INT16_MAX;
    uint32_t u32 = UINT32_MAX;
    int64_t big = INT64_MIN;
    uint64_t ubig = (uint64_t)big;
    size_t wrap = 0;
    wrap--;
    printf("%zu %td %u %d\n", len, d, (unsigned)u8, s16);
    printf("%u %ld %lu\n", u32, big, ubig);
    printf("%zu %zu\n", wrap, count_char("banana", 'a'));
    printf("%d\n", wrap == SIZE_MAX);
    return 0;
}
