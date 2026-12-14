// スマートポインタ（ADR-046）：配列を持つ unique_ptr<int[]>（vector を使う） はまだ
#include <iostream>
#include <memory>
#include <vector>
#include <map>
using namespace std;

int main() {
    unique_ptr<int[]> a(new int[3]);
    a[0] = 1;
    cout << a[0] << endl;
    return 0;
}
