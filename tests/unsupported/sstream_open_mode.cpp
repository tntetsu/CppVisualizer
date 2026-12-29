// ADR-052（<iomanip>・<sstream>）：開き方の指定（ios::app）はまだ
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
using namespace std;
int main() {
    ostringstream out("ab", ios::app);
    out << "c";
    cout << out.str() << endl;
    return 0;
}
