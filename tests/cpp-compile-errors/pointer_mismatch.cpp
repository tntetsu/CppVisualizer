// C++ の指す先の違うポインタ（ADR-039 で見つけた。g++ は cannot convert）
int main() {
    int y = 1;
    int *p = &y;
    char *c;
    c = p;
    return c != 0;
}
