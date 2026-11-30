#include <iostream>
using namespace std;

int main() {
    double d = 1.5;
    int &r = d;
    cout << r << endl;
    return 0;
}
