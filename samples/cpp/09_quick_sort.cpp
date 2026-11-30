#include <iostream>
#include <vector>
using namespace std;

void swap_values(int &a, int &b) {
    int tmp = a;
    a = b;
    b = tmp;
}

void quick_sort(vector<int> &arr, int lo, int hi) {
    if (lo >= hi) {
        return;
    }
    int pivot = arr[hi];
    int i = lo;
    for (int j = lo; j < hi; j++) {
        if (arr[j] < pivot) {
            swap_values(arr[i], arr[j]);
            i++;
        }
    }
    swap_values(arr[i], arr[hi]);
    quick_sort(arr, lo, i - 1);
    quick_sort(arr, i + 1, hi);
}

int main() {
    vector<int> arr = {5, 3, 8, 1, 2, 7};
    quick_sort(arr, 0, arr.size() - 1);
    for (int x : arr) {
        cout << x << " ";
    }
    cout << endl;
    return 0;
}
