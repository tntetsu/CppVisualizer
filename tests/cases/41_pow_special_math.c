#include <stdio.h>
#include <math.h>
int main(void) {
    double c = 0;
    double inf = 1.0 / c;
    printf("%f\n", pow(1.0, 1.0 / c));
    printf("%f\n", pow(-1.0, 1.0 / c));
    printf("%f\n", pow(-1.0, -inf));
    printf("%f\n", pow(1.0, c / c));
    printf("%f %f\n", pow(2.0, 10.0), pow(2.0, -inf));
    double x = 0.5;
    printf("%.10g %.10g %.10g\n", asin(x), acos(x), atan(x));
    printf("%.10g %.10g %.10g\n", sinh(x), cosh(x), tanh(x));
    printf("%.10g %.10g %.10g\n", log2(10.0), cbrt(-8.0), trunc(-3.7));
    printf("%.10g %.10g %.10g\n", hypot(3.0, 4.0), fmin(x, 0.3), fmax(x, c / c));
    return 0;
}
