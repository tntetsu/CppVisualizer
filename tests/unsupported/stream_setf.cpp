// ADR-052（<iomanip>・<sstream>）：cout.setf はまだ（操作子 fixed・left などを使う）
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
using namespace std;
int main() {
    cout.setf(ios::fixed);
    cout << 1.5 << endl;
    return 0;
}
