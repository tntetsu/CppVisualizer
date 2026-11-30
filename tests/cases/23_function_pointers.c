#include <stdio.h>

typedef int (*Op)(int, int);

// 名前のない引数のプロトタイプ（int *・関数へのポインタの型）
int apply(int (*)(int, int), int, int);
void show(const int *, int);
int total(int[], int);
int head(int[3]);

int add(int a, int b) {
    return a + b;
}

int sub(int a, int b) {
    return a - b;
}

int mul(int a, int b) {
    return a * b;
}

int apply(int (*f)(int, int), int x, int y) {
    int r = f(x, y);
    return r;
}

struct Calc {
    char sym;
    Op op;
};

// 関数へのポインタを返す関数（typedef を使わない書き方）
int (*choose(int k))(int, int) {
    return k > 0 ? add : sub;
}

Op pick(char c) {
    if (c == '-') {
        return sub;
    }
    return add;
}

int main(void) {
    int (*f)(int, int) = add;
    int r = f(3, 4);
    f = &sub;
    r = (*f)(r, 2);
    Op ops[3] = {add, sub, mul};
    struct Calc calc[2] = {{'+', add}, {'*', mul}};
    for (int i = 0; i < 3; i++) {
        printf("%d ", ops[i](6, 3));
    }
    printf("\n");
    for (int i = 0; i < 2; i++) {
        printf("%c %d\n", calc[i].sym, calc[i].op(5, 6));
    }
    printf("%d %d\n", r, apply(mul, 7, 8));
    Op g = pick('-');
    int x = g(10, 4);
    int y = choose(-1)(10, 4);
    printf("%d %d\n", x, y);
    Op h = NULL;
    if (h == NULL && f != NULL) {
        printf("null\n");
    }
    if (f == sub) {
        printf("f is sub\n");
    }
    int v[3] = {1, 2, 3};
    show(v, 3);
    int t = total(v, 3);
    printf("%d %d\n", t, head(v));
    return 0;
}

int total(int a[], int n) {
    int s = 0;
    for (int i = 0; i < n; i++) {
        s += a[i];
    }
    return s;
}

int head(int a[3]) {
    return a[0];
}

void show(const int *p, int n) {
    for (int i = 0; i < n; i++) {
        printf("%d ", p[i]);
    }
    printf("\n");
}
