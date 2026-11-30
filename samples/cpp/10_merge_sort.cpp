#include <iostream>
#include <vector>
using namespace std;

void merge(vector<int> &a, int lo, int mid, int hi) {
    vector<int> tmp;
    int i = lo, j = mid;
    while (i < mid && j < hi) {
        if (a[i] <= a[j]) {
            tmp.push_back(a[i++]);
        } else {
            tmp.push_back(a[j++]);
        }
    }
    while (i < mid) {
        tmp.push_back(a[i++]);
    }
    while (j < hi) {
        tmp.push_back(a[j++]);
    }
    for (int t = 0; t < tmp.size(); t++) {
        a[lo + t] = tmp[t];
    }
}

void merge_sort(vector<int> &a, int lo, int hi) {
    if (hi - lo <= 1) {
        return;
    }
    int mid = (lo + hi) / 2;
    merge_sort(a, lo, mid);
    merge_sort(a, mid, hi);
    merge(a, lo, mid, hi);
}

int main() {
    vector<int> arr = {5, 3, 8, 1, 2};
    merge_sort(arr, 0, arr.size());
    for (int x : arr) {
        cout << x << " ";
    }
    cout << endl;
    return 0;
}
