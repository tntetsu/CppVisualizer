#include <iostream>
#include <string>
using namespace std;

int main() {
    const string title = "draft";
    string next = "final";
    title = next;
    cout << title << endl;
    return 0;
}
