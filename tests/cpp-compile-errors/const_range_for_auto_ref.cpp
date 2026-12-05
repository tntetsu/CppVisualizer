#include <iostream>
#include <string>
using namespace std;

int main() {
    const string s = "abc";
    for (auto &c : s) {
        c = 'x';
    }
    cout << s << endl;
    return 0;
}
