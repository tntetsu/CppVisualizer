class Flag {
    bool on;
public:
    Flag(bool b) : on(b) {}
    explicit operator bool() const {
        return on;
    }
};
class Two {
    int v;
public:
    Two(int x) : v(x) {}
    operator int() const {
        return v;
    }
    operator double() const {
        return v;
    }
};
struct P {
    int x;
};
class Hidden {
    int v;
    operator int() const {
        return v;
    }
public:
    Hidden(int x) : v(x) {}
};
int take(int x) {
    return x;
}
int main() {
    Flag f(true);
    int x = take(f);
    return 0;
}
