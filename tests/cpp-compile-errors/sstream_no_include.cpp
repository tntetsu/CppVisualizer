// ADR-052（<iomanip>・<sstream>）：#include <sstream> を忘れた
#include <iostream>
#include <string>
using namespace std;
int main() {
    stringstream ss;
    ss << 1;
    return 0;
}
