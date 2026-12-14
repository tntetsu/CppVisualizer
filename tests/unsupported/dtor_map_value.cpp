#include <iostream>
#include <map>
using namespace std;
struct Item {
    int id;
    Item() : id(0) {}
    ~Item() { cout << "free " << id << endl; }
};
int main() {
    map<int, Item> m;
    m[1].id = 5;
    return 0;
}
