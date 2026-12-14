#include <iostream>
#include <set>
using namespace std;
struct P {
    int x;
    P(int v) : x(v) {}
    P &operator=(const P &o) {
        x = o.x;
        return *this;
    }
    bool operator<(const P &o) const { return x < o.x; }
};
int main() {
    set<P> s;
    s.insert(P(1));
    cout << s.size() << endl;
    return 0;
}
