// operator< のない構造体は map のキーにできない（使う所で g++ と同じ誤り。ADR-044）
#include <map>
using namespace std;
struct P {
    int x;
};
int main() {
    map<P, int> m;
    m[{1}] = 2;
    return 0;
}
