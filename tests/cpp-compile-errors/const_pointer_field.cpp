#include <iostream>
using namespace std;

struct Item {
    const char *name;
    int price;
};

int main() {
    Item it = {"pen", 100};
    it.name[0] = 'P';
    cout << it.name << endl;
    return 0;
}
