#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>
using namespace std;

int main() {
    // 1 行の文字列を、空白で区切って読む（istringstream）
    string line = "Al 82 Bo 67 Cy 95";
    istringstream in(line);
    vector<string> names;
    vector<int> scores;
    string name;
    int score;
    while (in >> name >> score) {
        names.push_back(name);
        scores.push_back(score);
    }
    // 幅をそろえて表にする（setw は次の 1 回だけ、left・right は続く）
    int sum = 0;
    for (size_t i = 0; i < names.size(); i++) {
        cout << left << setw(6) << names[i];
        cout << right << setw(4) << scores[i] << endl;
        sum += scores[i];
    }
    // 小数の桁を決める（fixed と setprecision は続く）
    double avg = (double)sum / names.size();
    cout << "avg " << fixed << setprecision(1) << avg << endl;
    // 文字列を組み立てる（ostringstream）
    ostringstream out;
    out << "max=" << setw(3) << setfill('0') << 95;
    out << " hex=" << hex << 255;
    string text = out.str();
    cout << text << endl;
    return 0;
}
