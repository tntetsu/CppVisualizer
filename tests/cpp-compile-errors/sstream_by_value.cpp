// ADR-052（<iomanip>・<sstream>）：値渡しの引数には渡せない（参照で渡す）
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
using namespace std;
void f(stringstream s) {
}
int main() {
    stringstream a;
    f(a);
    return 0;
}
