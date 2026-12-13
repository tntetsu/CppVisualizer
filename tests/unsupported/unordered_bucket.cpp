// unordered_set の bucket（要素が入るバケツの番号）はまだ（bucket_count・load_factor・reserve・rehash は使える。ADR-040）
#include <unordered_set>
using namespace std;
int main() {
    unordered_set<int> s = {1, 2, 3};
    return static_cast<int>(s.bucket(2)) - 2;
}
