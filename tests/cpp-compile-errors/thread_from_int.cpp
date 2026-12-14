// thread に数は入れられない（ADR-048）
#include <thread>
using namespace std;
int main() {
    thread t = 1;
    return 0;
}
