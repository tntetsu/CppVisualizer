// 時間の値を int に入れることはできない（d.count() で取り出す。ADR-048）
#include <chrono>
using namespace std;
int main() {
    chrono::milliseconds d(5);
    int x = d;
    return x;
}
