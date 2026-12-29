// ADR-052（<iomanip>・<sstream>）：操作子 ws・skipws・hexfloat などはまだ
#include <iostream>
#include <sstream>
#include <string>
using namespace std;
int main() {
    istringstream in("  a b");
    string s;
    getline(in >> ws, s);
    cout << s << endl;
    return 0;
}
