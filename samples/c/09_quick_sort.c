#include <stdio.h>

void swap(int *a, int *b) {
    int tmp = *a;
    *a = *b;
    *b = tmp;
}

void quick_sort(int arr[], int lo, int hi) {
    if (lo >= hi) {
        return;
    }
    int pivot = arr[hi];
    int i = lo;
    for (int j = lo; j < hi; j++) {
        if (arr[j] < pivot) {
            swap(&arr[i], &arr[j]);
            i++;
        }
    }
    swap(&arr[i], &arr[hi]);
    quick_sort(arr, lo, i - 1);
    quick_sort(arr, i + 1, hi);
}

int main(void) {
    int arr[] = {5, 3, 8, 1, 2, 7};
    int n = sizeof arr / sizeof arr[0];
    quick_sort(arr, 0, n - 1);
    for (int i = 0; i < n; i++) {
        printf("%d ", arr[i]);
    }
    printf("\n");
    return 0;
}
