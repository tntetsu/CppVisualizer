// クラスの中の enum はまだ（ADR-039 で見つけた。これまでは誤った構文エラー）
struct Light {
    enum Color { RED, GREEN };
    Color c = GREEN;
};
int main() {
    Light l;
    return l.c;
}
