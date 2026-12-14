// 書き込む先の back_inserter はまだ（書き込む先は、要素の数を先に決めた vector のイテレーターにする。ADR-045）
#include <iostream>
#include <vector>
#include <algorithm>
#include <iterator>
using namespace std;
int main() {
    vector<int> a = {1, 2}, b;
    copy(a.begin(), a.end(), back_inserter(b));
    cout << b.size() << endl;
    return 0;
}
