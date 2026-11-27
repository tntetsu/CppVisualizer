#include <stdio.h>

typedef struct {
    char name[8];
    int score;
} Student;

int main(void) {
    Student students[] = {{"Alice", 82}, {"Bob", 95}, {"Carol", 78}};
    int n = sizeof students / sizeof students[0];
    for (int i = 0; i < n - 1; i++) {
        for (int j = 0; j < n - 1 - i; j++) {
            if (students[j].score < students[j + 1].score) {
                Student tmp = students[j];
                students[j] = students[j + 1];
                students[j + 1] = tmp;
            }
        }
    }
    for (int i = 0; i < n; i++) {
        printf("%s %d\n", students[i].name, students[i].score);
    }
    return 0;
}
