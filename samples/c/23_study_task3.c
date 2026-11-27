// [Task 3] 外側のループの 2 回目（i = 1）が完了した直後、
// 配列 arr の中身はどうなっていますか？
// （最終結果ではなく、途中の状態を答えてください）

#include <stdio.h>

void bubble_sort(int arr[], int n) {
    for (int i = 0; i < n - 1; i++) {
        for (int j = 0; j < n - 1 - i; j++) {
            if (arr[j] > arr[j + 1]) {
                int temp = arr[j];
                arr[j] = arr[j + 1];
                arr[j + 1] = temp;
            }
        }
    }
}

int main(void) {
    int arr[] = {5, 3, 8, 1, 9};
    bubble_sort(arr, 5);
    return 0;
}
