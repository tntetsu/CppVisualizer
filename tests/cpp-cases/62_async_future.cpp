// スレッドの段階 2（ADR-048 の追記）：std::async と future。get で結果を受け取る。タスクの中の例外は get で投げ直される
#include <iostream>
#include <future>
#include <stdexcept>
#include <vector>
using namespace std;

long sum(int a, int b) {
    long s = 0;
    for (int i = a; i <= b; i++) {
        s += i;
    }
    return s;
}

int checked(int x) {
    if (x < 0) {
        throw invalid_argument("negative");
    }
    return x * 2;
}

int main() {
    auto f = async(sum, 1, 100);
    future<long> g = async(launch::deferred, sum, 1, 10);
    long a = f.get();
    long b = g.get();
    cout << a << " " << b << endl;
    cout << f.valid() << endl;
    auto h = async(checked, -1);
    try {
        int r = h.get();
        cout << r << endl;
    } catch (const invalid_argument &e) {
        cout << "caught " << e.what() << endl;
    }
    try {
        f.get();
    } catch (const future_error &e) {
        cout << e.what() << endl;
    }
    vector<future<int>> fs;
    for (int i = 1; i <= 3; i++) {
        fs.push_back(async([i] { return i * i; }));
    }
    int total = 0;
    for (auto &x : fs) {
        total += x.get();
    }
    cout << "total " << total << endl;
    return 0;
}
