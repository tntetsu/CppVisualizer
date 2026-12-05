#include <iostream>
#include <vector>
using namespace std;

void addScore(const vector<int> &scores, int s) {
    scores.push_back(s);
}

int main() {
    vector<int> scores = {70, 80};
    addScore(scores, 90);
    cout << scores.size() << endl;
    return 0;
}
