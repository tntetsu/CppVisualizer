// 式の中の { }（ADR-033）：演算の中には書けない（書けるのは宣言の初期化・return・= の右・関数の引数・push_back）
#include <iostream>
using namespace std;
int main() {
    cout << (1 + {2}) << endl;
    return 0;
}
