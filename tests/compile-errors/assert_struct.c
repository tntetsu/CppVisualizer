/* assert（ADR-051）：構造体は条件にできない */
#include <assert.h>

struct P {
    int x;
};

int main(void) {
    struct P p = {1};
    assert(p);
    return 0;
}
