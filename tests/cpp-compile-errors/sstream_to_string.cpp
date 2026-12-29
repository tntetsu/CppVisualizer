// ADR-052（<iomanip>・<sstream>）：stringstream は string に入れられない（str() を使う）
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    stringstream s;
    string t = s;
    return 0;
}
