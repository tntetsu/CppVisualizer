#include <stdio.h>
#include <stdlib.h>
#include <time.h>

time_t saved = 100;

int main(void) {
    int ok = time(NULL) > 0;
    time_t now = saved + 5;
    srand((unsigned)now);
    int flags = 0b1010;
    unsigned mask = 0B11u;
    double h = 0x1.8p3;
    double g = 0x10p-2;
    printf("%d %ld %zu\n", ok, (long)now, sizeof(time_t));
    printf("%d %u %g %g\n", flags, mask, h, g);
    return 0;
}
