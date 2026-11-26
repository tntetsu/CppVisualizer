#include <stdio.h>
#include <string.h>

int main(void) {
    char s[10] = "cat";
    char t[10];
    strcpy(t, s);
    t[0] = 'b';
    printf("%s %s %zu\n", s, t, strlen(s));
    const char *msg = "hello";
    int count = 0;
    for (const char *p = msg; *p != '\0'; p++) {
        if (*p == 'l') {
            count++;
        }
    }
    printf("%d\n", count);
    return 0;
}
