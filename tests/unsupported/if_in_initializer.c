#include <stdio.h>
int a[] = {
    1,
#if 1
    2,
#endif
    3
};
int main(void) {
    printf("%d\n", a[1]);
    return 0;
}
