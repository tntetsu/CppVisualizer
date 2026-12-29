// ADR-052（<iomanip>・<sstream>）：stringstream を要素にする vector はまだ
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
using namespace std;
int main() {
    vector<stringstream> v;
    cout << v.size() << endl;
    return 0;
}
