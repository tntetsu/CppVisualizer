// ADR-052（<iomanip>・<sstream>）：stringstream は写せない
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    stringstream a;
    stringstream b = a;
    return 0;
}
