#include <iostream>
using namespace std;

class Counter {
public:
    void add() {
        count++;
    }
    int get() const {
        return count;
    }
private:
    int count = 0;
};

void show(const Counter *c) {
    c->add();
    cout << c->get() << endl;
}

int main() {
    Counter c;
    show(&c);
    return 0;
}
