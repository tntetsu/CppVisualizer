#include <iostream>
#include <vector>
#include <string>
#include <algorithm>
using namespace std;

struct Student {
    string name;
    int score;
};

// sort に渡す比べ方の関数：a を b より先にするなら true を返す
bool byName(const Student &a, const Student &b) {
    return a.name < b.name;
}

int main() {
    vector<Student> students = {{"Carol", 78}, {"Alice", 82}, {"Dave", 88}, {"Bob", 95}};
    sort(students.begin(), students.end(), byName);
    for (const Student &s : students) {
        cout << s.name << " ";
    }
    cout << endl;
    // ラムダ式：その場で書く比べ方の関数（点数の高い順）
    sort(students.begin(), students.end(), [](const Student &a, const Student &b) {
        return a.score > b.score;
    });
    for (const Student &s : students) {
        cout << s.name << " " << s.score << endl;
    }
    // キャプチャ：外の変数 pass を使い、count を書き換える
    int pass = 80;
    int count = 0;
    auto check = [pass, &count](const Student &s) {
        if (s.score >= pass) {
            count++;
        }
    };
    for (const Student &s : students) {
        check(s);
    }
    cout << count << " passed" << endl;
    return 0;
}
