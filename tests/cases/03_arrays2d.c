#include <stdio.h>

int trace(int m[][3], int n) {
    int s = 0;
    for (int i = 0; i < n; i++) s += m[i][i];
    return s;
}

int main(void) {
    int m[3][3] = {{1, 2, 3}, {4, 5, 6}, {7, 8, 9}};
    printf("%d\n", trace(m, 3));
    for (int i = 0; i < 3; i++) {
        for (int j = 0; j < 3; j++) printf("%3d", m[i][j] * 2);
        printf("\n");
    }
    int z[2][4] = {{1}, {2, 3}};
    for (int i = 0; i < 2; i++) for (int j = 0; j < 4; j++) printf("%d", z[i][j]);
    printf("\n");
    int b[] = {5, 4, 3};
    printf("%zu %zu\n", sizeof b, sizeof b / sizeof b[0]);
    printf("%zu %zu\n", sizeof m, sizeof m[0]);
    int *row = m[1];
    printf("%d %d\n", row[0], row[2]);
    return 0;
}
