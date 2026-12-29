// 台帳 XR-070：合う operator<< がない（P 用だけがある）ので、vector<int> は cout に書けない
#include <iostream>
#include <vector>
using namespace std;

struct P {
    int x;
};

ostream &operator<<(ostream &os, const P &p) {
    return os << p.x;
}

int main() {
    vector<int> v = {1, 2, 3};
    cout << v << endl;
    return 0;
}
