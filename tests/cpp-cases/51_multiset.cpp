// multiset：同じ値を何度でも入れられる集合（ADR-042）
#include <iostream>
#include <set>
#include <string>
#include <functional>
#include <iterator>
using namespace std;

struct Job {
    int prio;
    string name;
    bool operator<(const Job &o) const {
        return prio < o.prio;
    }
};

int main() {
    multiset<int> scores = {70, 85, 70, 92, 85, 70};
    scores.insert(85);
    cout << scores.size() << " " << scores.count(70) << " " << scores.count(85) << endl;
    {
        // 消した要素のイテレーターは、gdb では解放したメモリを読むので、消したらすぐブロックを出る
        auto it = scores.find(85);
        auto jt = scores.insert(70);
        cout << *it << " " << distance(scores.begin(), it) << " " << distance(scores.begin(), jt) << endl;
        cout << *jt << " ";
        scores.erase(it);
    }
    cout << scores.count(85) << endl;
    size_t removed = scores.erase(70);
    cout << removed << " " << scores.size() << endl;
    for (int x : scores) {
        cout << x << " ";
    }
    cout << endl;
    multiset<int, greater<int>> desc;
    desc.insert(3);
    desc.insert(9);
    desc.insert(3);
    cout << *desc.begin() << " " << *prev(desc.end()) << " " << desc.count(3) << endl;
    multiset<Job> jobs;
    jobs.insert({2, "write"});
    jobs.insert({1, "read"});
    jobs.insert({2, "test"});
    jobs.insert({1, "plan"});
    for (const Job &j : jobs) {
        cout << j.prio << j.name << " ";
    }
    cout << endl;
    // 比べ方の関数を呼ぶ行で宣言すると、gdb はまだ値のない lo を見るので、先に作ってから代入する
    auto lo = jobs.begin();
    auto hi = jobs.end();
    lo = jobs.lower_bound({2, ""});
    hi = jobs.upper_bound({2, ""});
    cout << lo->name << " " << distance(lo, hi) << " " << jobs.count({1, ""}) << endl;
    jobs.erase(jobs.begin());
    cout << jobs.begin()->name << " " << jobs.size() << endl;
    return 0;
}
