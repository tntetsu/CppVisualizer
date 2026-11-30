#include <iostream>
#include <vector>
using namespace std;

int linear_search(const vector<int> &arr, int target) {
    for (int i = 0; i < arr.size(); i++) {
        if (arr[i] == target) {
            return i;
        }
    }
    return -1;
}

int main() {
    vector<int> arr = {4, 2, 7, 1, 9, 3};
    cout << linear_search(arr, 9) << endl;
    return 0;
}
