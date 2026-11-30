#include <iostream>
#include <string>
#include <cstdio>
using namespace std;

string greet(const string &name) {
    return "Hello, " + name + "!";
}

int count_char(string s, char c) {
    int n = 0;
    for (int i = 0; i < s.size(); i++) {
        if (s[i] == c) {
            n++;
        }
    }
    return n;
}

int main() {
    string s = "banana";
    string t;
    cout << s << " " << s.size() << " " << s.length() << " " << t.empty() << endl;
    t = s;
    t[0] = 'B';
    cout << s << " " << t << endl;
    s += "s";
    s.push_back('!');
    cout << s << endl;
    cout << greet("Taro") << endl;
    cout << count_char(s, 'a') << endl;
    cout << s.substr(1, 3) << " " << s.substr(4) << endl;
    cout << s.find("na") << " " << s.find('z') << endl;
    string a = "apple", b = "apricot";
    cout << (a < b) << (a == "apple") << (a != b) << endl;
    cout << a.at(1) << a.front() << a.back() << endl;
    std::string c = to_string(42) + " " + to_string(1.5);
    cout << c << endl;
    cout << stoi("123") + 1 << " " << stod("2.5") * 2 << endl;
    a.append("s");
    a.pop_back();
    cout << a << endl;
    string word;
    cin >> word;
    string line;
    getline(cin, line);
    getline(cin, line);
    cout << "[" << word << "][" << line << "]" << endl;
    printf("%s\n", word.c_str());
    return 0;
}
