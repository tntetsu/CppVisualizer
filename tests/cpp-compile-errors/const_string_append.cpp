#include <iostream>
#include <string>
using namespace std;

void addSuffix(const string &s, string suffix) {
    s.append(suffix);
}

int main() {
    string name = "file";
    addSuffix(name, ".txt");
    cout << name << endl;
    return 0;
}
