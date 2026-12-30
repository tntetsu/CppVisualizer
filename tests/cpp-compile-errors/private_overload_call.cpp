// public と private の同じ名前の関数（ADR-054）：private の方は、クラスの外から呼べない
class N {
public:
    void s(int a) { }
private:
    void s(int a, int b) { }
};

int main() {
    N n;
    n.s(1, 2);
    return 0;
}
