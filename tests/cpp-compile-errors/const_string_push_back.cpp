#include <iostream>
#include <string>
using namespace std;

int main() {
    const string word = "abc";
    word.push_back('d');
    cout << word << endl;
    return 0;
}
