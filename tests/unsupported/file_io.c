#include <stdio.h>
int main(void) {
    FILE *fp = fopen("/dev/null", "r");
    if (fp != NULL) {
        fclose(fp);
    }
    return 0;
}
