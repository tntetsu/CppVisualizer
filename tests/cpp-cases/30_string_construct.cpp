#include <iostream>
#include <string>
using namespace std;

struct Point {
    int x;
    double y;
};

class Banner {
public:
    Banner(int w) : line(w, '-') {
    }
    string line;
};

string greet(string name) {
    return string("hi ") + name;
}

int main() {
    Point p = Point{2, 1.5};
    cout << p.x << " " << p.y << endl;
    Point q = Point{};
    cout << q.x << " " << q.y << endl;
    string s = string("ab");
    string e = string();
    string t = std::string(s);
    string u = string{"cd"};
    cout << s << "|" << e << "|" << t << "|" << u << endl;
    string g = greet(string("x"));
    cout << g << endl;
    int len = string("len").size();
    cout << len << endl;
    string a(3, 'x');
    string b = string(4, 'y');
    Banner bn(5);
    int n = 2;
    string stars = string(n, '*');
    cout << a << "|" << b << "|" << bn.line << "|" << stars << endl;
    return 0;
}
