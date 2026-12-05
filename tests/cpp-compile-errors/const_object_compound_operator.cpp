#include <iostream>
using namespace std;

struct Money {
    int yen;
    Money &operator+=(int y) {
        yen += y;
        return *this;
    }
};

int main() {
    const Money m = {100};
    m += 50;
    cout << m.yen << endl;
    return 0;
}
