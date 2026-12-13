// イテレーター（ADR-038）：逆向きのイテレーター（rbegin・rend）はまだ
#include <iostream>
#include <vector>
using namespace std;
int main() {
    vector<int> v = {1, 2, 3};
    for (auto it = v.rbegin(); it != v.rend(); ++it) {
        cout << *it << endl;
    }
    return 0;
}
