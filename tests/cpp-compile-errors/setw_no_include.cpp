// ADR-052（<iomanip>・<sstream>）：#include <iomanip> を忘れた
#include <iostream>
using namespace std;
int main() {
    cout << setw(4) << 1 << endl;
    return 0;
}
