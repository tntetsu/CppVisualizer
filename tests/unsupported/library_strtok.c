#include <stdio.h>
#include <string.h>
int main(void) {
    char s[] = "a,b";
    char *t = strtok(s, ",");
    printf("%s\n", t);
    return 0;
}
