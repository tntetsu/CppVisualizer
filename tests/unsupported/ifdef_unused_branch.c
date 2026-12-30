#include <stdio.h>
#ifdef _MSC_VER
typedef unsigned __int64 u64;
#else
typedef unsigned long long u64;
#endif
int main(void) {
    u64 x = 5;
    printf("%llu\n", x);
    return 0;
}
