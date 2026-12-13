// 範囲 for の { … }（initializer_list）はまだ（ADR-034 で見つけた。これまでは誤りと言っていた）
#include <iostream>
using namespace std;
int main() {
    for (int x : {5, 1, 4}) {
        cout << x << endl;
    }
    return 0;
}
