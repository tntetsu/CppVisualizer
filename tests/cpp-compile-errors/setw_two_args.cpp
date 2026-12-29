// ADR-052（<iomanip>・<sstream>）：setw には幅を 1 つ渡す
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    cout << setw(3, 4);
    return 0;
}
