class Add {
    int base;
public:
    Add(int b) : base(b) {}
    int operator()(int x) const {
        return base + x;
    }
};
int main() {
    Add add5(5);
    int y = add5();
    return y;
}
