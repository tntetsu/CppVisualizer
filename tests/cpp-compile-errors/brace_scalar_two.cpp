// 式の中の { }（ADR-033）：数に入れる { } には値を 1 つだけ
#include <iostream>
using namespace std;
int main() {
    int k = 0;
    k = {1, 2};
    cout << k << endl;
    return 0;
}
