#include <stdio.h>

typedef struct {
    char name[8];
    int score;
} Student;

double average(const Student s[], int n) {
    int total = 0;
    for (int i = 0; i < n; i++) {
        total += s[i].score;
    }
    return (double)total / n;
}

int main(void) {
    Student s[3] = {{"Aoi", 80}, {"Ken", 65}, {"Mio", 92}};
    s[1].score = 70;
    printf("%.2f\n", average(s, 3));
    return 0;
}
