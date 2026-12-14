// ラベルと goto（ADR-049 ★2）：C++ では、初期化つきの宣言を飛び越える goto は g++ と同じ文面で止める（C は通す）
#include <iostream>
using namespace std;
int main() {
    int n = 1;
    if (n > 0) {
        goto print;
    }
    int twice = n * 2;
print:
    cout << n << endl;
    return 0;
}
