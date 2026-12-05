#include <iostream>
#include <string>
using namespace std;

void shout(string &s) {
    s += "!";
}

int main() {
    const string msg = "hi";
    shout(msg);
    cout << msg << endl;
    return 0;
}
