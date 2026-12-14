// for_each の戻り値（渡した関数オブジェクト）を使うことはまだ（ADR-045）
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;
struct Sum {
    int total;
    void operator()(int x) {
        total += x;
    }
};
int main() {
    vector<int> v = {1, 2};
    Sum s = for_each(v.begin(), v.end(), Sum{0});
    cout << s.total << endl;
    return 0;
}
