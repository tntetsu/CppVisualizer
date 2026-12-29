// assert（ADR-051）：<cassert> を読み込んでいない
#include <iostream>

int main() {
    int n = 1;
    assert(n == 1);
    return 0;
}
