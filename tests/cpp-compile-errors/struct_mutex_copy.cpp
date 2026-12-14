// mutex のフィールドのあるクラスは写せない（ADR-048）
#include <mutex>
using namespace std;
struct C {
    mutex mu;
    int x = 0;
};
int main() {
    C c;
    C d = c;
    return d.x;
}
