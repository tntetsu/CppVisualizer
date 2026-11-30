int add(int a, int b) {
    return a + b;
}

int main(void) {
    int (*f)(int, int) = add;
    int r = f(1);
    return r;
}
