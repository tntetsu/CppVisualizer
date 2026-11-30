#include <iostream>
#include <string>
using namespace std;

int main() {
    string s = "cat";
    string t = s;   // 写す（t を変えても s は変わらない）
    t[0] = 'b';
    cout << s << " " << t << " " << s.size() << endl;
    string msg = "hello";
    int count = 0;
    for (char c : msg) {
        if (c == 'l') {
            count++;
        }
    }
    cout << count << " " << msg + ", world" << endl;
    return 0;
}
