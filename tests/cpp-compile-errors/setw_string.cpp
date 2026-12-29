// ADR-052（<iomanip>・<sstream>）：setw の幅は整数
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    cout << setw("a");
    return 0;
}
