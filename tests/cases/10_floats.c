#include <stdio.h>
#include <math.h>

int main(void) {
    double d = 3.14159265358979;
    printf("%f %.2f %.0f %10.3f %-10.1f|\n", d, d, d, d, d);
    printf("%e %.3e %E\n", d, 123456.789, 0.000123);
    printf("%g %g %g %g %g\n", d, 100000.0, 1000000.0, 0.0001, 0.00001);
    printf("%.2f %.2f %.2f\n", 0.125, 0.375, 2.675);
    float f = 0.1f;
    printf("%f %.10f\n", f, f);
    printf("%f %f\n", sqrt(2.0), pow(2, 10));
    printf("%f %f %f\n", floor(-2.5), ceil(-2.5), fabs(-3.0));
    double avg = (1 + 2 + 2) / 3;
    printf("%f\n", avg);
    printf("%f\n", (1 + 2 + 2) / 3.0);
    printf("%.1f\n", 1e10);
    printf("%g\n", 1.0 / 3);
    int n = 7;
    printf("%.3f\n", n / 2.0);
    return 0;
}
