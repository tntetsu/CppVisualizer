#include <iostream>
#include <string>
#include <vector>
using namespace std;

template <typename T>
T maxOf(T a, T b) {
    if (a > b) {
        return a;
    }
    return b;
}

template <typename T>
void swapValues(T *a, T *b) {
    T t = *a;
    *a = *b;
    *b = t;
}

template <typename T>
T sumOf(const vector<T> &v) {
    T total = 0;
    for (int i = 0; i < (int)v.size(); i++) {
        total = total + v[i];
    }
    return total;
}

template <typename A, typename B>
A firstOf(A a, B b) {
    cout << b << endl;
    return a;
}

template <typename T>
T power(T x, int n) {
    if (n == 0) {
        return 1;
    }
    return x * power(x, n - 1);
}

template <typename T>
class Stack {
public:
    Stack() {
        n = 0;
    }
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
    int size() const {
        return n;
    }
private:
    T items[10];
    int n;
};

template <typename K, typename V>
struct Pair {
    K key;
    V value;
};

template <typename T>
int countOf(Stack<T> &s) {
    return s.size();
}

int main() {
    int x = maxOf(3, 5);
    double y = maxOf(2.5, 1.5);
    double z = maxOf<double>(2, 7.5);
    char c = maxOf('a', 'q');
    cout << x << " " << y << " " << z << " " << c << endl;
    int p = 1;
    int q = 2;
    swapValues(&p, &q);
    cout << p << " " << q << endl;
    vector<int> v = {1, 2, 3};
    int s = sumOf(v);
    vector<double> w = {0.5, 0.25};
    double t = sumOf(w);
    cout << s << " " << t << endl;
    int f = firstOf(4, 2.5);
    cout << f << endl;
    long long big = power(2LL, 10);
    double half = power(0.5, 3);
    cout << big << " " << half << endl;
    Stack<int> st;
    st.push(10);
    st.push(20);
    int cnt = countOf(st);
    int top = st.pop();
    cout << cnt << " " << top << " " << st.empty() << endl;
    Stack<double> sd;
    sd.push(1.5);
    cout << sd.pop() << endl;
    cout << sd.empty() << endl;
    Pair<int, double> pr;
    pr.key = 1;
    pr.value = 0.5;
    cout << pr.key << " " << pr.value << endl;
    int sz = sizeof(Stack<int>);
    int psz = sizeof(Pair<int, double> *);
    Stack<int> s2 = Stack<int>();
    Stack<double> s3 = Stack<double>{};
    cout << sz << " " << psz << " " << s2.size() << " " << s3.size() << endl;
    return 0;
}
