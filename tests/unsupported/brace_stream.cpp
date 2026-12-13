// 式の中の { }（ADR-033）：数・クラス・pair・vector・map・string のほかの型（ストリームなど）の値を { } で書くことはまだ
#include <iostream>
using namespace std;
void hello(ostream &os) {
    os << "hi" << endl;
}
int main() {
    hello({cout});
    return 0;
}
