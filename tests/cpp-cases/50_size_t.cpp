// size_t・std::size_t・<cstdint> の型（ADR-041）
#include <iostream>
#include <vector>
#include <string>
#include <cstdint>
using namespace std;

size_t sum_lengths(const vector<string> &words) {
    size_t total = 0;
    for (size_t i = 0; i < words.size(); i++) {
        total += words[i].size();
    }
    return total;
}

int main() {
    vector<string> words = {"apple", "kiwi", "fig"};
    size_t total = sum_lengths(words);
    std::size_t n = words.size();
    int64_t big = INT64_MAX;
    uint8_t b = 200;
    b += 100;
    std::int32_t m = static_cast<std::int32_t>(n) - 5;
    vector<size_t> lens;
    for (const string &w : words) {
        lens.push_back(w.size());
    }
    size_t pos = words[0].find('z');
    cout << total << " " << n << " " << big << " " << static_cast<int>(b) << " " << m << endl;
    cout << lens[0] << lens[1] << lens[2] << " " << (pos == string::npos) << " " << sizeof(size_t) << endl;
    return 0;
}
