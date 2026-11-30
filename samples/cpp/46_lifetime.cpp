#include <iostream>
#include <string>
using namespace std;

class Tracer {
    string name;
public:
    Tracer(string n) : name(n) {
        cout << "ctor " << name << endl;
    }
    Tracer() : Tracer("default") {}
    ~Tracer() {
        cout << "dtor " << name << endl;
    }
    string get() const {
        return name;
    }
};

// new[] の要素を作るコンストラクタは、委譲しない（gdb は new[] の中の委譲するコンストラクタの外側のフレームで止まらず、
// 変数の状態の比較（line-state）で比べられないため。エンジンの振る舞いは、Tracer c; の委譲で比べている）
class Item {
public:
    Item() {
        cout << "item" << endl;
    }
    ~Item() {
        cout << "item gone" << endl;
    }
};

class Pair {
    Tracer first;
    Tracer second;
public:
    Pair(string a, string b) : first(a), second(b) {
        cout << "pair ready" << endl;
    }
    ~Pair() {
        cout << "pair gone" << endl;
    }
};

Tracer global("global");

Tracer make(string n) {
    Tracer t(n);
    return t;
}

void byValue(Tracer t) {
    cout << "inside " << t.get() << endl;
}

void byRef(const Tracer &t) {
    cout << "ref " << t.get() << endl;
}

int main() {
    cout << "main start" << endl;
    Tracer a("a");
    {
        Tracer b("b");
        Tracer c;
    }
    Tracer m = make("made");
    byValue(Tracer("temp"));
    byRef(a);
    cout << Tracer("expr").get() << endl;
    for (int i = 0; i < 2; i++) {
        Tracer loop("loop");
    }
    Pair p("x", "y");
    Item *arr = new Item[2];
    delete[] arr;
    cout << "main end" << endl;
    return 0;
}
