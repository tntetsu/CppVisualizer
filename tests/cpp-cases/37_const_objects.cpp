#include <iostream>
#include <map>
#include <string>
#include <vector>
using namespace std;

class Shelf {
public:
    void add(string title) {
        titles.push_back(title);
    }
    int count() const {
        return titles.size();
    }
    string first() const {
        return titles.at(0);
    }
    int totalLength() const {
        int n = 0;
        for (const string &t : titles) {
            n += t.size();
        }
        return n;
    }
private:
    vector<string> titles;
};

int sum(const vector<int> &v) {
    int s = 0;
    for (auto &x : v) {
        s += x;
    }
    return s;
}

void report(const Shelf &s) {
    cout << s.count() << " " << s.first() << " " << s.totalLength() << endl;
}

int main() {
    const vector<int> scores = {70, 85, 90};
    cout << sum(scores) << " " << scores[1] << " " << scores.at(2) << " " << scores.front() << endl;
    vector<int> copy = scores;
    copy.push_back(100);
    cout << copy.size() << " " << scores.size() << endl;
    const string name = "Alice";
    string greeting = "Hi, " + name;
    greeting += name[0];
    cout << greeting << " " << name.length() << endl;
    const map<string, int> ages = {{"Bob", 30}};
    cout << ages.at("Bob") << " " << ages.count("Ann") << endl;
    Shelf shelf;
    shelf.add("C");
    shelf.add("C++");
    report(shelf);
    const Shelf &view = shelf;
    cout << view.count() << endl;
    return 0;
}
