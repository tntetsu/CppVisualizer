// スレッド（ADR-048）：作る・join・引数（写す・std::ref・const の参照）・ラムダ式・vector<thread>・joinable
#include <iostream>
#include <thread>
#include <vector>
#include <string>
using namespace std;

int results[4];

void square(int i) {
    results[i] = i * i;
}

void addTo(int &total, int n) {
    total += n;
}

void greet(const string &name, int times) {
    for (int i = 0; i < times; i++) {
        cout << "hello " << name << endl;
    }
}

int main() {
    thread a(square, 1);
    thread b(square, 2);
    a.join();
    b.join();
    cout << results[1] << " " << results[2] << endl;
    int total = 0;
    thread c(addTo, ref(total), 5);
    c.join();
    thread d(addTo, std::ref(total), 7);
    d.join();
    cout << total << endl;
    vector<thread> ts;
    for (int i = 0; i < 4; i++) {
        ts.emplace_back(square, i);
    }
    for (auto &t : ts) {
        t.join();
    }
    for (int i = 0; i < 4; i++) {
        cout << results[i] << " ";
    }
    cout << endl;
    string name = "abc";
    thread e(greet, name, 2);
    e.join();
    int k = 3;
    thread f([k, &total] {
        total += k;
        cout << "lambda " << k << endl;
    });
    cout << f.joinable() << endl;
    f.join();
    cout << f.joinable() << " " << total << endl;
    thread g;
    cout << g.joinable() << endl;
    return 0;
}
