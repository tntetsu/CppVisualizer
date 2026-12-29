// ADR-052（<iomanip>・<sstream>）：getline の先が const の文字列
#include <iostream>
#include <sstream>
#include <string>
using namespace std;
int main() {
    istringstream in("a b");
    const string s = "x";
    getline(in, s);
    return 0;
}
