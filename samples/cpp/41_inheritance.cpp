#include <iostream>
#include <string>
using namespace std;

// 基底クラス：どの動物にもある名前と、鳴き方（仮想関数）
class Animal {
protected:
    string name;
public:
    Animal(string n) : name(n) {}
    virtual ~Animal() {}
    virtual string sound() const {
        return "...";
    }
    void speak() const {
        cout << name << ": " << sound() << endl;
    }
};

// 派生クラス：Animal を受け継ぎ、鳴き方を上書きする
class Dog : public Animal {
public:
    Dog(string n) : Animal(n) {}
    string sound() const override {
        return "Woof";
    }
};

class Cat : public Animal {
    int lives;
public:
    Cat(string n) : Animal(n), lives(9) {}
    string sound() const override {
        return "Meow";
    }
};

int main() {
    Dog d("Pochi");
    Cat c("Tama");
    Animal a("Someone");
    // 基底クラスへのポインタで、いろいろな動物をまとめて扱う
    Animal *zoo[3] = {&d, &c, &a};
    for (int i = 0; i < 3; i++) {
        zoo[i]->speak();
    }
    Animal *p = new Cat("Mike");
    p->speak();
    delete p;
    return 0;
}
