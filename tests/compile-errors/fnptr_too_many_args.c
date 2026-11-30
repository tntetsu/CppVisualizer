int add(int a, int b) {
    return a + b;
}

int main(void) {
    int (*ops[2])(int, int) = {add, add};
    int r = ops[1](1, 2, 3);
    return r;
}
