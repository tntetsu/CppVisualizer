/* assert（ADR-051）：assert は値を返さない */
#include <assert.h>

int main(void) {
    int x = 3;
    int y = assert(x);
    return y;
}
