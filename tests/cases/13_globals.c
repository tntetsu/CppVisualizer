#include <stdio.h>
#include <stdbool.h>

#define N 5
#define SQUARE(x) ((x) * (x))
#define MAX(a, b) ((a) > (b) ? (a) : (b))

int counter;
int table[N];
const double RATE = 0.5;

enum Color { RED, GREEN = 5, BLUE };

void tick(void) {
    counter++;
}

int main(void) {
    for (int i = 0; i < N; i++) {
        tick();
        table[i] = SQUARE(i + 1);
    }
    printf("%d %d %d\n", counter, table[0], table[4]);
    printf("%d %d\n", MAX(3, 8), MAX(-1, -5));
    printf("%d %d %d\n", RED, GREEN, BLUE);
    enum Color c = BLUE;
    if (c == BLUE) printf("blue\n");
    bool done = false;
    printf("%d\n", done);
    done = 1;
    if (done) printf("done %.1f\n", RATE * 4);
    return 0;
}
