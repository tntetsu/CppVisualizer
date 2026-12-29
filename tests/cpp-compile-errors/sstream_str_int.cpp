// ADR-052（<iomanip>・<sstream>）：str に渡すのは文字列
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    ostringstream a;
    a.str(1);
    return 0;
}
