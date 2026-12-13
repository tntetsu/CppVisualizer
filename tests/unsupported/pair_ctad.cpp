// pair（ADR-033）：< > を書かない pair（クラステンプレートの引数の推論）はまだ
#include <iostream>
#include <utility>
#include <vector>
using namespace std;
int main() {
    pair p(1, 2);
    cout << p.first << endl;
    return 0;
}
