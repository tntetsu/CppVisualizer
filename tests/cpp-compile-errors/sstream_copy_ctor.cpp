// ADR-052（<iomanip>・<sstream>）：ostringstream は写せない
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    ostringstream a;
    ostringstream b(a);
    return 0;
}
