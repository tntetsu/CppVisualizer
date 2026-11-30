#include <iostream>
#include <map>
#include <string>
#include <vector>
using namespace std;

int main() {
    map<string, int> count;
    vector<string> words = {"the", "cat", "the", "dog", "cat", "the"};
    for (const string &w : words) {
        count[w]++;
    }
    for (auto &p : count) {
        cout << p.first << ": " << p.second << endl;
    }
    cout << count.size() << " " << count.count("cat") << " " << count.count("cow") << endl;
    cout << count.at("dog") << endl;
    count.erase("dog");
    count["ant"] = 9;
    for (const auto &p : count) {
        cout << p.first << "=" << p.second << " ";
    }
    cout << endl;
    map<int, string> names = {{3, "c"}, {1, "a"}, {2, "b"}};
    names[2] += "!";
    for (auto &p : names) {
        p.second += "?";
    }
    for (auto p : names) {
        cout << p.first << p.second << " ";
    }
    cout << endl;
    map<char, double> scores;
    scores['x'] = 1.5;
    cout << scores['x'] + scores['y'] << " " << scores.size() << endl;
    return 0;
}
