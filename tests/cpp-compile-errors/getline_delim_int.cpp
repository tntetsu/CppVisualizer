// ADR-052（<iomanip>・<sstream>）：getline の区切りは文字
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    stringstream s("a;b");
    string p;
    getline(s, p, 59);
    return 0;
}
