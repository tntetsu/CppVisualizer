#include <iostream>
#include <map>
#include <string>
using namespace std;

int main() {
    const map<string, int> stock = {{"apple", 3}};
    stock.at("apple") = 5;
    cout << stock.at("apple") << endl;
    return 0;
}
