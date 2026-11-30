#include <iostream>
#include <string>
using namespace std;

int main() {
    string s = "cat";
    s.at(0) = 'b';
    s.front() = 'B';
    s.back() = 'g';
    cout << s << endl;
    int a[3] = {1, 2, 3};
    double sum = 0;
    for (const double &d : a) {
        sum += d / 2;
    }
    cout << sum << endl;
    string empty;
    empty.clear();
    cout << empty.size() << empty.empty() << endl;
    return 0;
}
