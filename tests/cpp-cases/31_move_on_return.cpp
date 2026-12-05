#include <iostream>
#include <string>
#include <vector>
#include <map>
using namespace std;

class Tag {
public:
    Tag(string s) : text(s) {
    }
    ~Tag() {
        cout << "bye " << text << endl;
    }
    string text;
};

struct Rec {
    string name;
    int n;
    vector<int> marks;
};

struct Box {
    Rec rec;
    string label;
};

string pick(string a, string b) {
    if (a > b) {
        return a;
    }
    return (b);
}

string make() {
    string t = "made";
    t += "!";
    return t;
}

string choose(int c) {
    string a = "aa";
    string b = "bb";
    if (c > 0) {
        return a;
    }
    return b;
}

vector<int> grow(vector<int> v) {
    v.push_back(9);
    return v;
}

map<string, int> addOne(map<string, int> m) {
    m["one"] = 1;
    return m;
}

Rec bump(Rec r) {
    r.n++;
    return r;
}

Box relabel(Box b) {
    b.label = "new";
    return b;
}

string keep(const string s) {
    return s;
}

Tag twoLocals(int c) {
    Tag x("x");
    Tag y("y");
    if (c > 0) {
        return x;
    }
    return y;
}

int main() {
    string x = "apple";
    string y = "banana";
    string z = pick(x, y);
    string w = make();
    string p = choose(1);
    string q = choose(0);
    cout << z << " " << w << " " << p << " " << q << endl;
    vector<int> v = {1};
    vector<int> u = grow(v);
    map<string, int> m;
    map<string, int> m2 = addOne(m);
    cout << v.size() << " " << u.size() << " " << m2.size() << endl;
    Rec r1;
    r1.name = "r";
    r1.n = 1;
    r1.marks.push_back(5);
    Rec r2 = bump(r1);
    cout << r1.name << " " << r2.name << " " << r2.n << " " << r2.marks.size() << endl;
    Box b1;
    b1.label = "old";
    b1.rec.name = "in";
    Box b2 = relabel(b1);
    cout << b2.label << " " << b2.rec.name << endl;
    string k = keep(x);
    cout << k << endl;
    Tag t = twoLocals(0);
    cout << t.text << endl;
    return 0;
}
