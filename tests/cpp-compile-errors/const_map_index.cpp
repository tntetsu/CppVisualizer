#include <iostream>
#include <map>
#include <string>
using namespace std;

int lookup(const map<string, int> &ages, string name) {
    return ages[name];
}

int main() {
    map<string, int> ages = {{"Ann", 20}};
    cout << lookup(ages, "Ann") << endl;
    return 0;
}
