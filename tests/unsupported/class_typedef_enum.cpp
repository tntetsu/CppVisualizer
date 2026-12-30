#include <iostream>
class T {
public:
    typedef enum { NO = -1, MAYBE, YES } Value;
    Value v;
};
int main() {
    T t;
    t.v = T::YES;
    std::cout << t.v << std::endl;
    return 0;
}
