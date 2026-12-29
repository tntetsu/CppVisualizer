// ADR-052（<iomanip>・<sstream>）：代入もできない
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    stringstream a, b;
    a = b;
    return 0;
}
