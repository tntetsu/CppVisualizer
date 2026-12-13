// 自分のクラスの範囲 for（ADR-039）：begin() が private
class Bag {
    int d[2] = {1, 2};
    int *begin() {
        return d;
    }
public:
    int *end() {
        return d + 2;
    }
};
int main() {
    Bag b;
    int s = 0;
    for (int x : b) {
        s += x;
    }
    return s;
}
