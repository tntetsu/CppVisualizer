#include <cstdlib>
int main() {
    int *p = malloc(sizeof(int));
    free(p);
    return 0;
}
