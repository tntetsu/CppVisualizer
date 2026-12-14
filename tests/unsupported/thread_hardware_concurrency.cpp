// std::thread::hardware_concurrency はまだ（前は「型の名前 thread は、ここには書けません」という誤った構文エラーだった。ADR-048）
#include <iostream>
#include <thread>
#include <mutex>
#include <atomic>
#include <vector>
#include <algorithm>
using namespace std;
int main() {
    cout << (thread::hardware_concurrency() > 0) << endl;
    return 0;
}
