// 入力欄に数をいくつか書いてから Run してください（例：3 8 5）。
// cin で 1 つずつ読み、合計と最大値を求めます。

#include <iostream>
#include <climits>
using namespace std;

int main() {
    int count = 0;
    int sum = 0;
    int max = INT_MIN;
    int x;
    while (cin >> x) {
        count++;
        sum += x;
        if (x > max) {
            max = x;
        }
    }
    if (count == 0) {
        cout << "no input" << endl;
        return 0;
    }
    cout << "count: " << count << endl;
    cout << "sum: " << sum << endl;
    cout << "max: " << max << endl;
    return 0;
}
