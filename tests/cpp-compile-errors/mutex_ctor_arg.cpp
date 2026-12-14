// mutex は引数なしで作る（ADR-048）
#include <mutex>
using namespace std;
int main() {
    mutex m(1);
    return 0;
}
