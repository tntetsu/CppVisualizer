// ADR-052（<iomanip>・<sstream>）：setbase はまだ（hex・oct・dec を使う）
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
using namespace std;
int main() {
    cout << setbase(16) << 255 << endl;
    return 0;
}
