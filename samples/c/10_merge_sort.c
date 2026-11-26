#include <stdio.h>

void merge(int a[], int lo, int mid, int hi) {
    int tmp[16];
    int i = lo, j = mid, k = 0;
    while (i < mid && j < hi) {
        if (a[i] <= a[j]) {
            tmp[k++] = a[i++];
        } else {
            tmp[k++] = a[j++];
        }
    }
    while (i < mid) {
        tmp[k++] = a[i++];
    }
    while (j < hi) {
        tmp[k++] = a[j++];
    }
    for (int t = 0; t < k; t++) {
        a[lo + t] = tmp[t];
    }
}

void merge_sort(int a[], int lo, int hi) {
    if (hi - lo <= 1) {
        return;
    }
    int mid = (lo + hi) / 2;
    merge_sort(a, lo, mid);
    merge_sort(a, mid, hi);
    merge(a, lo, mid, hi);
}

int main(void) {
    int arr[] = {5, 3, 8, 1, 2};
    merge_sort(arr, 0, 5);
    for (int i = 0; i < 5; i++) {
        printf("%d ", arr[i]);
    }
    printf("\n");
    return 0;
}
