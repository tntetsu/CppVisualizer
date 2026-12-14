// スマートポインタ（ADR-046）：shared_ptr の vector を写す はまだ
#include <iostream>
#include <memory>
#include <vector>
#include <map>
using namespace std;

int main() {
    vector<shared_ptr<int>> v;
    v.push_back(make_shared<int>(1));
    vector<shared_ptr<int>> w = v;
    cout << *w[0] << endl;
    return 0;
}
