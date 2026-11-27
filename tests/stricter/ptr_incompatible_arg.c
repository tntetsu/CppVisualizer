void f(int *p) {
    *p = 1;
}
int main(void) {
    long x = 0;
    f(&x);
    return 0;
}
