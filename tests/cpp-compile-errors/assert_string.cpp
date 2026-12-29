// assert（ADR-051）：string は条件にできない
#include <cassert>
#include <string>

int main() {
    std::string s = "a";
    assert(s);
    return 0;
}
