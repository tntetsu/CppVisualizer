#include <iostream>
#include <string>
#include <vector>
using namespace std;

struct Student {
    string name;
    int score;
};

int main() {
    vector<Student> students = {{"Alice", 82}, {"Bob", 95}, {"Carol", 78}};
    int n = students.size();
    for (int i = 0; i < n - 1; i++) {
        for (int j = 0; j < n - 1 - i; j++) {
            if (students[j].score < students[j + 1].score) {
                Student tmp = students[j];
                students[j] = students[j + 1];
                students[j + 1] = tmp;
            }
        }
    }
    for (const Student &s : students) {
        cout << s.name << " " << s.score << endl;
    }
    return 0;
}
