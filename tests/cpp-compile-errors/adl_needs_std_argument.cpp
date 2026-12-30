// std:: を書かない名前（ADR-054）：引数が std の型でなければ、見つからない
#include <algorithm>
#include <iostream>

int main() {
    int a = 1;
    int b = 2;
    std::cout << max(a, b) << std::endl;
    return 0;
}
