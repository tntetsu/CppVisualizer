#include <cstdlib>
#include <iostream>
using namespace std;

int main() {
    const int *p = (int *)malloc(sizeof(int));
    free(p);
    return 0;
}
