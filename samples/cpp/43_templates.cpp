#include <iostream>
#include <string>
using namespace std;

// 関数テンプレート：型を T として 1 つ書き、呼び出すときの引数の型で T が決まる
template <typename T>
T maxOf(T a, T b) {
    if (a > b) {
        return a;
    }
    return b;
}

// クラステンプレート：Stack<int> のように、使うときに型を書く
template <typename T>
class Stack {
public:
    void push(T v) {
        items[n] = v;
        n++;
    }
    T pop() {
        n--;
        return items[n];
    }
    bool empty() const {
        return n == 0;
    }
private:
    T items[10];
    int n = 0;
};

int main() {
    int x = maxOf(3, 5);              // T は int に決まる（コールスタックは maxOf<int>）
    double y = maxOf(2.5, 1.5);       // T は double
    char c = maxOf('a', 'q');         // T は char
    double z = maxOf<double>(2, 7.5); // < > に書くと、2 は double に変換される
    cout << x << " " << y << " " << c << " " << z << endl;

    Stack<int> st;
    st.push(10);
    st.push(20);
    Stack<string> words;
    words.push("hello");
    words.push("world");
    while (!st.empty()) {
        cout << st.pop() << endl;
    }
    while (!words.empty()) {
        cout << words.pop() << endl;
    }
    return 0;
}
