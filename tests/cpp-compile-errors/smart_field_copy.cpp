// スマートポインタ（ADR-046）：unique_ptr のフィールドのあるクラスを写す
#include <iostream>
#include <memory>
#include <vector>
using namespace std;
struct Node {
    int v;
    unique_ptr<Node> next;
};
int main() {
    Node a;
    a.v = 1;
    Node b = a;
    cout << b.v << endl;
    return 0;
}
