#include <iostream>
using namespace std;

class Counter {
public:
    int get() const {
        count++;
        return count;
    }
    int count = 0;
};

int main() {
    Counter c;
    cout << c.get() << endl;
    return 0;
}
