// ADR-052（<iomanip>・<sstream>）：cout に str はない
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    cout.str();
    return 0;
}
