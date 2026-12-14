// ラベルと goto（ADR-049）：後ろへ飛ぶと、ラベルより後に作ったオブジェクトのデストラクタが呼ばれ、もう一度作られる
#include <iostream>
using namespace std;

struct Ticket {
    int id;
    Ticket(int i) : id(i) {
        cout << "make " << id << endl;
    }
    ~Ticket() {
        cout << "drop " << id << endl;
    }
};

int main() {
    int n = 0;
again:
    Ticket t(n);
    n++;
    if (n < 3) {
        goto again;
    }
    for (int i = 0; i < 3; i++) {
        Ticket u(10 + i);
        if (i == 1) {
            goto out;
        }
    }
out:
    cout << "end " << t.id << endl;
    return 0;
}
