#include <iostream>
#include <string>
#include <vector>
using namespace std;

struct Fruit {
    string name;
    string color;
};

int main() {
    vector<Fruit> fruits = {{"banana", "yellow"}, {"apple", "red"}, {"cherry", "red"}, {"blueberry", "blue"}};
    int n = fruits.size();
    // 名前の辞書順に並べ替える（挿入ソート）
    for (int i = 1; i < n; i++) {
        Fruit key = fruits[i];
        int j = i - 1;
        while (j >= 0 && fruits[j].name > key.name) {
            fruits[j + 1] = fruits[j];
            j--;
        }
        fruits[j + 1] = key;
    }
    for (const Fruit &f : fruits) {
        cout << f.name << " (" << f.color << ")" << endl;
    }
    return 0;
}
