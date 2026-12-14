#include <iostream>
#include <future>
using namespace std;

// from から to までの和
long sumRange(int from, int to) {
    long sum = 0;
    for (int i = from; i <= to; i++) {
        sum += i;
    }
    return sum;
}

int main() {
    // async は関数を別のスレッドで動かし、結果を受け取る future を返す
    future<long> low = async(sumRange, 1, 50);
    future<long> high = async(sumRange, 51, 100);
    long a = low.get();           // 結果が出るまで待って受け取る（get は 1 回だけ）
    long b = high.get();
    cout << a << " + " << b << " = " << a + b << endl;
    return 0;
}
