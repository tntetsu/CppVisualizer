#include <iostream>
#include <string>
using namespace std;

int table[3]{10, 20, 30};

int next_id() {
    static int id = 0;
    id = id + 1;
    return id;
}

class Tag {
public:
    Tag(string s) : text(s) {
        cout << "tag " << text << endl;
    }
    ~Tag() {
        cout << "bye " << text << endl;
    }
    string text;
};

class Note {
public:
    Tag tag = Tag("t");
    Tag other{"o"};
    Tag third = string("3");
    int n = next_id();
};

class Grid {
public:
    Grid() {
        total = 0;
        for (int i = 0; i < 3; i++) {
            total = total + nums[i];
        }
    }
    int nums[3] = {1, 2, 3};
    int zeros[4] = {};
    double rates[2]{1.5};
    int total;
};

struct Point {
    int xy[2] = {7, 8};
    int k = 5;
};

int main() {
    Note a;
    cout << a.tag.text << a.other.text << a.third.text << a.n << endl;
    Grid g;
    cout << g.total << " " << g.zeros[3] << " " << g.rates[0] << " " << g.rates[1] << endl;
    Point p;
    Point q = {};
    Point r{{1, 2}, 3};
    cout << p.xy[1] << " " << q.xy[0] << " " << q.k << " " << r.xy[0] << r.k << endl;
    int vals[]{4, 5, 6};
    Point pts[2]{{{1, 1}, 1}, {}};
    cout << vals[2] << " " << table[1] << " " << pts[0].k << pts[1].xy[0] << endl;
    return 0;
}
