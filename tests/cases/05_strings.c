#include <stdio.h>
#include <string.h>

int count(const char *s, char c) {
    int n = 0;
    while (*s) {
        if (*s == c) n++;
        s++;
    }
    return n;
}

int main(void) {
    char s[20] = "hello";
    printf("%s %zu\n", s, strlen(s));
    strcat(s, ", world");
    printf("%s %zu\n", s, strlen(s));
    char t[20];
    strcpy(t, s);
    t[0] = 'H';
    printf("%s|%s\n", s, t);
    printf("%d %d %d\n", strcmp("abc", "abd") < 0, strcmp("b", "a") > 0, strcmp("x", "x"));
    printf("%d\n", count("banana", 'a'));
    const char *msg = "pointer";
    printf("%c %c %s\n", msg[0], *(msg + 3), msg + 4);
    printf("[%8s][%-8s][%.3s]\n", "abc", "abc", "abcdef");
    puts("puts line");
    putchar('X');
    putchar('\n');
    char word[] = "abc";
    printf("%zu %zu\n", sizeof word, strlen(word));
    for (int i = 0; word[i] != '\0'; i++) word[i] = word[i] - 'a' + 'A';
    printf("%s\n", word);
    printf("日本語\n");
    return 0;
}
