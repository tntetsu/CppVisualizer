// ブロックの中の using namespace std;（ADR-054）は、そのブロックの外では効かない
#include <iostream>

void first() {
    using namespace std;
    cout << 1 << endl;
}

int main() {
    first();
    cout << 2 << endl;
    return 0;
}
