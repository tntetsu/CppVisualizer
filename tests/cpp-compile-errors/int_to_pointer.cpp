// C++ の整数からポインタへの変換（ADR-039 で見つけた。g++ は -fpermissive の誤り）
int main() {
    int y = 1;
    char *q = y;
    return q != 0;
}
