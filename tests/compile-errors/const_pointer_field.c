#include <stdio.h>

struct Item {
    const char *name;
    int price;
};

int main(void) {
    struct Item it = {"pen", 100};
    it.price = 120;
    it.name[0] = 'P';
    printf("%s %d\n", it.name, it.price);
    return 0;
}
