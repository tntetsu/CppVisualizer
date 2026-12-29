// ADR-052（<iomanip>・<sstream>）：stringstream を値で返す関数はまだ（本物は移して返す）
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
using namespace std;
stringstream make() {
    stringstream s;
    s << 1;
    return s;
}
int main() {
    stringstream t = make();
    cout << t.str() << endl;
    return 0;
}
