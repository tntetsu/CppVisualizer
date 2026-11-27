#include <stdio.h>

int linear_search(const int arr[], int n, int target) {
    for (int i = 0; i < n; i++) {
        if (arr[i] == target) {
            return i;
        }
    }
    return -1;
}

int main(void) {
    int arr[] = {4, 2, 7, 1, 9, 3};
    printf("%d\n", linear_search(arr, 6, 9));
    return 0;
}
