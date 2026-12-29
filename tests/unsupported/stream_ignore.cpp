// ADR-052（<iomanip>・<sstream>）：ストリームの ignore・get・peek などのメソッドはまだ
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
using namespace std;
int main() {
    istringstream in("a,b");
    in.ignore(2);
    string s;
    in >> s;
    cout << s << endl;
    return 0;
}
