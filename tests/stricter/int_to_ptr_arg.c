void f(int *p) {
    *p = 1;
}
int main(void) {
    int x = 0;
    f(x);
    return 0;
}
