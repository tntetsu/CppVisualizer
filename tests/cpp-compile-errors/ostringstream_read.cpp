// ADR-052（<iomanip>・<sstream>）：ostringstream からは読めない
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    ostringstream a;
    int x;
    a >> x;
    return 0;
}
