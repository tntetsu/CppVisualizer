// operator< のない構造体のキー：find でも同じ誤り（ADR-044）
#include <map>
using namespace std;
struct P {
    int x;
};
int main() {
    map<P, int> m;
    P q = {1};
    return (int)m.count(q);
}
