// ADR-052（<iomanip>・<sstream>）：stringstream のフィールドはまだ
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
using namespace std;
struct Log {
    stringstream buf;
};
int main() {
    Log g;
    g.buf << 1;
    cout << g.buf.str() << endl;
    return 0;
}
