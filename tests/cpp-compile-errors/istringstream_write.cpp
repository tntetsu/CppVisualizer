// ADR-052（<iomanip>・<sstream>）：istringstream には書けない
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    istringstream a("x");
    a << 1;
    return 0;
}
