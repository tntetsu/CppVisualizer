#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>

typedef struct {
    int scores[3];
    char tag[4];
} Record;

int main(int argc, char *argv[]) {
    printf("%d\n", argc);
    printf("[%*d] [%-*d] [%.*f]\n", 5, 42, 4, 7, 2, 3.14159);
    printf("%d %d\n", abs(-5), abs(3));
    printf("%d %d %d\n", atoi("123"), atoi("  -45x"), atoi("abc"));
    char buf[8];
    strncpy(buf, "hi", 5);
    printf("%s %d %d\n", buf, buf[3], buf[4]);
    printf("%d %d\n", strncmp("abcd", "abcx", 3), strncmp("abcd", "abcx", 4) < 0);
    printf("%c %c %d %d\n", toupper('a'), tolower('Q'), isdigit('7') != 0, isalpha('7') != 0);
    Record r1 = {{1, 2, 3}, "ab"};
    Record r2 = r1;
    r2.scores[0] = 100;
    printf("%d %d %s\n", r1.scores[0], r2.scores[0], r2.tag);
    Record rs[2] = {{{1, 1, 1}, "x"}, {{2, 2, 2}, "y"}};
    rs[0] = rs[1];
    printf("%d %s\n", rs[0].scores[2], rs[0].tag);
    char c1, c2;
    int got = scanf(" %c-%c", &c1, &c2);
    printf("%d %c %c\n", got, c1, c2);
    int ch = getchar();
    printf("%d\n", ch);
    int bad = scanf("x%d", &got);
    printf("%d\n", bad);
    return 0;
}
