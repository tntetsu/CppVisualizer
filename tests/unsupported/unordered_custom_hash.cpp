// unordered_map の 3 つ目の型引数（自分で書いたハッシュの型）はまだ（ADR-040）
#include <unordered_map>
#include <string>
using namespace std;
struct MyHash {
    unsigned long operator()(const string &s) const {
        return s.size();
    }
};
int main() {
    unordered_map<string, int, MyHash> m;
    m["a"] = 1;
    return m["a"] - 1;
}
