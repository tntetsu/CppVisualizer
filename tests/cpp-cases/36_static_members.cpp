#include <iostream>
#include <string>
using namespace std;

class Account {
public:
    Account(string n, int b) : name(n), balance(b) {
        count++;
        total = total + b;
    }
    ~Account() {
        count--;
    }
    static int getCount();
    static double average() {
        return 1.0 * total / count;
    }
    void show() const {
        cout << name << " " << balance << " / " << count << endl;
    }
private:
    string name;
    int balance;
    static int count;
    static int total;
public:
    static constexpr double RATE = 0.5;
    static inline int created = 0;
};

int Account::count = 0;
int Account::total;

int Account::getCount() {
    created = created + 1;
    return count;
}

class Saving : public Account {
public:
    Saving(string n) : Account(n, 100) {
    }
    int bonus() const {
        return static_cast<int>(RATE * getCount());
    }
};

int main() {
    Account a("a", 30);
    {
        Account b("b", 50);
        b.show();
        cout << Account::getCount() << endl;
    }
    Saving s("s");
    Account *p = &s;
    p->show();
    cout << Account::average() << " " << s.bonus() << " " << Account::created << endl;
    cout << a.getCount() << " " << p->getCount() << endl;
    return 0;
}
