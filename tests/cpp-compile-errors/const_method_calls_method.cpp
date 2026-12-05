#include <iostream>
using namespace std;

class Account {
public:
    void deposit(int a) {
        balance += a;
    }
    int report() const {
        deposit(0);
        return balance;
    }
private:
    int balance = 100;
};

int main() {
    Account a;
    cout << a.report() << endl;
    return 0;
}
