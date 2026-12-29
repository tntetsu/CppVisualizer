// ADR-052（<iomanip>・<sstream>）：ostringstream は istream & に結び付けられない
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    ostringstream a;
    istream &r = a;
    return 0;
}
