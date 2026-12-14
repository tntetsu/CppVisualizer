// 時間の型に数をそのまま入れることはできない（chrono::milliseconds(5) と書く。ADR-048）
#include <chrono>
using namespace std;
int main() {
    chrono::milliseconds d = 5;
    return 0;
}
