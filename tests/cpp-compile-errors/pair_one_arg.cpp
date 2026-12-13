// pair（ADR-033）：値 1 つでは作れない
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    pair<int, int> p(1);
    cout << p.first << endl;
    return 0;
}
