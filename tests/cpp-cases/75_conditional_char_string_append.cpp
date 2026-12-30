#include <iostream>
#include <string>
int main() {
    bool b = true;
    std::cout << (b ? 'a' : 'b') << std::endl;
    for (int count = 1; count <= 20; count++) {
        std::cout << count << ((count % 10 == 0) ? '\n' : ' ');
    }
    std::cout << (b ? 1 : 'x') << (b ? 2.5 : 1) << std::endl;
    std::string k;
    char c = 'b';
    k += c + 'A' - 'a';
    k += 'x';
    k += 65 + 1;
    for (int i = 0; i < 3; i++) {
        k += '0' + i;
    }
    std::cout << k << " \u0041\u3042" << std::endl;
    return 0;
}
