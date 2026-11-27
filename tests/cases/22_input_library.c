#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>

int main(void) {
    char name[8];
    int age;
    int n = scanf("%7s %d", name, &age);
    printf("%d [%s] %d\n", n, name, age);
    int w;
    int rest;
    n = scanf("%3d%d", &w, &rest);
    printf("%d %d %d\n", n, w, rest);
    char word[4];
    scanf("%3s", word);
    printf("[%s]\n", word);
    scanf("%s", name);
    printf("[%s]\n", name);
    int a;
    int b;
    n = scanf("%d %*d %d", &a, &b);
    printf("%d %d %d\n", n, a, b);
    int h;
    int o;
    scanf("%x %o", &h, &o);
    printf("%d %d\n", h, o);
    double d;
    float f;
    scanf("%lf %f", &d, &f);
    printf("%g %g\n", d, f);
    char two[2];
    scanf(" %2c", two);
    printf("%c%c\n", two[0], two[1]);
    char line[32];
    int c = getchar();
    printf("%d\n", c);
    char *r = fgets(line, sizeof line, stdin);
    printf("[%s] %d\n", line, r == line);
    r = fgets(line, 5, stdin);
    printf("[%s]\n", line);
    r = fgets(line, sizeof line, stdin);
    printf("[%s]\n", line);
    char buf[32];
    int len = sprintf(buf, "%s-%03d-%.2f", "id", 7, 2.5);
    printf("%s %d\n", buf, len);
    char small[6];
    len = snprintf(small, sizeof small, "%d", 1234567);
    printf("%s %d\n", small, len);
    printf("%g %g %g\n", atof("3.25xyz"), atof("  -1e3"), atof("abc"));
    const char *s = "hello, world";
    printf("%s|%s\n", strchr(s, 'o'), strrchr(s, 'o'));
    printf("%d %d\n", strchr(s, 'z') == NULL, (int)(strchr(s, '\0') - s));
    printf("%s %d\n", strstr(s, "wor"), strstr(s, "xyz") == NULL);
    printf("%d %d %d\n", isalnum('a') != 0, isalnum('5') != 0, isalnum('-') != 0);
    r = fgets(line, sizeof line, stdin);
    printf("%d\n", r == NULL);
    return 0;
}
