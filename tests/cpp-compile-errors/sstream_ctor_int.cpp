// ADR-052（<iomanip>・<sstream>）：作るときに渡すのは文字列
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
int main() {
    stringstream a(5);
    return 0;
}
