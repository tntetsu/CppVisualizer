#include <iostream>
using namespace std;

int main() {
    int n;
    cin >> n;
    int sum = 0;
    for (int i = 0; i < n; i++) {
        int v;
        cin >> v;
        sum += v;
    }
    double d;
    char w[16];
    cin >> d >> w;
    cout << "sum = " << sum << ", d = " << d << ", w = " << w << endl;
    int x;
    int count = 0;
    while (cin >> x) {
        count++;
    }
    cout << "count = " << count << ", x = " << x << endl;
    return 0;
}
