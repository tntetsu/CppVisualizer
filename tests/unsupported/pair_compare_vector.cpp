// pair（ADR-033）：vector を持つ pair の比べはまだ
#include <iostream>
#include <utility>
#include <vector>
using namespace std;
int main() {
    pair<int, vector<int>> p;
    pair<int, vector<int>> q;
    cout << (p < q) << endl;
    return 0;
}
