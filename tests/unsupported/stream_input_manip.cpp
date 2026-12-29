// ADR-052（<iomanip>・<sstream>）：入力のストリームに書く操作子（>> hex）はまだ
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
using namespace std;
int main() {
    istringstream in("ff");
    int n = 0;
    in >> hex >> n;
    cout << n << endl;
    return 0;
}
