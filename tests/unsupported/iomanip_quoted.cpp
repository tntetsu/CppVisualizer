// ADR-052（<iomanip>・<sstream>）：quoted はまだ
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
using namespace std;
int main() {
    string s = "a b";
    cout << quoted(s) << endl;
    return 0;
}
