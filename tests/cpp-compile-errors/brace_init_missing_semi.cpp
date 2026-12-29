// 台帳 XR-070：{ } で初期化する宣言の終わりの ; がない
#include <iostream>
#include <vector>
using namespace std;

int main() {
    vector<int> v{1, 2, 3}
    cout << v[0] << endl;
    return 0;
}
