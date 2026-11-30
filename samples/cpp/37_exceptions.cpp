#include <iostream>
#include <string>
#include <vector>
#include <stdexcept>
using namespace std;

class Guard {
    string name;
public:
    Guard(string n) : name(n) {
        cout << "enter " << name << endl;
    }
    ~Guard() {
        cout << "leave " << name << endl;
    }
};

int divide(int a, int b) {
    if (b == 0) {
        throw runtime_error("division by zero");
    }
    return a / b;
}

void inner(int n) {
    Guard g("inner");
    if (n < 0) {
        throw n;
    }
    cout << "inner ok" << endl;
}

int main() {
    try {
        cout << divide(10, 2) << endl;
        cout << divide(1, 0) << endl;
        cout << "not reached" << endl;
    } catch (const runtime_error &e) {
        cout << "caught: " << e.what() << endl;
    }
    vector<int> v = {1, 2, 3};
    try {
        cout << v.at(5) << endl;
    } catch (const out_of_range &e) {
        cout << "range: " << e.what() << endl;
    }
    try {
        Guard outer("outer");
        inner(1);
        inner(-7);
    } catch (int code) {
        cout << "code " << code << endl;
    }
    try {
        int n = stoi("abc");
        cout << n << endl;
    } catch (const exception &e) {
        cout << "exception: " << e.what() << endl;
    }
    try {
        throw "text";
    } catch (...) {
        cout << "something" << endl;
    }
    try {
        try {
            throw logic_error("first");
        } catch (const logic_error &e) {
            cout << "rethrow " << e.what() << endl;
            throw;
        }
    } catch (const exception &e) {
        cout << "outer got " << e.what() << endl;
    }
    string s = "abc";
    try {
        s.at(10);
    } catch (out_of_range &e) {
        cout << e.what() << endl;
    }
    cout << "end" << endl;
    return 0;
}
