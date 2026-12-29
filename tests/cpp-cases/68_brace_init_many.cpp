// 台帳 XR-070：要素が 3 つ以上の { } で初期化する宣言（vector・set・構造体・const・大域・1 行に 2 つ）
#include <iostream>
#include <set>
#include <string>
#include <vector>
using namespace std;

struct P {
    int x;
    int y;
    int z;
};

vector<int> g{10, 20, 30};

int main() {
    vector<int> v{1, 2, 3};
    const vector<int> w{4, 5, 6, 7};
    std::vector<double> d{1.5, 2, 3};
    vector<string> names{"a", "b", "c"};
    set<int> s{3, 1, 2};
    P p{1, 2, 3};
    int n = 2;
    vector<int> e{n, n + 1, n * 2}, f{7, 8, 9};
    int sum = 0;
    for (int i = 0; i < int(v.size()); i++) {
        vector<int> t{i, i, i};
        sum += v[i] + t[2];
    }
    cout << sum << " " << w.size() << " " << d[0] << " " << names[2] << endl;
    cout << *s.begin() << " " << p.z << " " << e[2] << " " << f[0] << " " << g[1] << endl;
    return 0;
}
