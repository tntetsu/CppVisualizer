#include <iostream>
#include <string>
using namespace std;

class Account {
private:
    string owner;
    int balance;
public:
    Account(string name, int initial = 0) : owner(name), balance(initial) {}
    void deposit(int amount) {
        balance += amount;
    }
    bool withdraw(int amount);
    int getBalance() const {
        return balance;
    }
    string getOwner() const {
        return owner;
    }
};

bool Account::withdraw(int amount) {
    if (amount > balance) {
        return false;
    }
    balance -= amount;
    return true;
}

struct Point {
    int x;
    int y;
    int dist2() const {
        return x * x + y * y;
    }
    void move(int dx, int dy) {
        x += dx;
        this->y += dy;
    }
};

int main() {
    Account a("Taro", 100);
    Account b("Hanako");
    a.deposit(50);
    bool ok = a.withdraw(30);
    bool ng = b.withdraw(10);
    cout << a.getOwner() << " " << a.getBalance() << " " << ok << endl;
    cout << b.getOwner() << " " << b.getBalance() << " " << ng << endl;
    Point p = {3, 4};
    cout << p.dist2() << endl;
    p.move(1, -1);
    cout << p.x << " " << p.y << endl;
    Point *pp = &p;
    pp->move(1, 1);
    cout << pp->dist2() << endl;
    Account *c = new Account("Jiro", 5);
    c->deposit(5);
    cout << c->getBalance() << endl;
    delete c;
    return 0;
}
