/* assert（ADR-051）：引数は 1 つ */
#include <assert.h>

int main(void) {
    int a = 1;
    assert(a, 2);
    return 0;
}
