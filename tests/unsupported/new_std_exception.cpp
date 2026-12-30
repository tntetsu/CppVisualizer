#include <iostream>
#include <stdexcept>
int main() {
    try {
        throw new std::runtime_error("U");
    } catch (std::runtime_error *e) {
        std::cout << e->what() << std::endl;
        delete e;
    }
    return 0;
}
