#include <iostream>
using namespace std;
template <typename K, typename V>
struct Pair {
    K key;
    V value;
};
int main() {
    Pair<int> p;
    p.key = 1;
    cout << p.key << endl;
    return 0;
}
