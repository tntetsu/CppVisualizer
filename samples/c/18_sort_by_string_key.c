#include <stdio.h>
#include <string.h>

typedef struct {
    const char *name;
    const char *color;
} Fruit;

int main(void) {
    Fruit fruits[] = {{"banana", "yellow"}, {"apple", "red"}, {"cherry", "red"}, {"blueberry", "blue"}};
    int n = sizeof fruits / sizeof fruits[0];
    // 名前の辞書順に並べ替える（挿入ソート）
    for (int i = 1; i < n; i++) {
        Fruit key = fruits[i];
        int j = i - 1;
        while (j >= 0 && strcmp(fruits[j].name, key.name) > 0) {
            fruits[j + 1] = fruits[j];
            j--;
        }
        fruits[j + 1] = key;
    }
    for (int i = 0; i < n; i++) {
        printf("%s (%s)\n", fruits[i].name, fruits[i].color);
    }
    return 0;
}
