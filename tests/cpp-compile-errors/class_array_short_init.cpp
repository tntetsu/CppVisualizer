#include <iostream>
using namespace std;

class C {
public:
    C(int v) : id(v) {
    }
    int id;
};

int main() {
    C a[3] = {1, 2};
    cout << a[0].id << endl;
    return 0;
}
