// [Task 1] このコードにはバグがあります。
// 実行すると結果が 1 2 3 5 8 9 になりません。
// ツールを使ってバグの原因を見つけ、どの行を修正すべきか答えてください。

#include <iostream>
#include <vector>
using namespace std;

void selection_sort(vector<int> &arr) {
    int n = arr.size();
    for (int i = 0; i < n - 1; i++) {
        int min_idx = i + 1;
        for (int j = i + 1; j < n; j++) {
            if (arr[j] < arr[min_idx]) {
                min_idx = j;
            }
        }
        int temp = arr[i];
        arr[i] = arr[min_idx];
        arr[min_idx] = temp;
    }
}

int main() {
    vector<int> arr = {5, 3, 8, 1, 9, 2};
    selection_sort(arr);
    for (int x : arr) {
        cout << x << " ";
    }
    cout << endl;
    return 0;
}
