// ADR-052（<iomanip>・<sstream>）：eof に引数はない
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    stringstream s;
    int n = s.eof(1);
    return 0;
}
