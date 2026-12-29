// <sstream>（ADR-052）：stringstream・ostringstream・istringstream
#include <iostream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>
using namespace std;

struct Point {
    int x;
    int y;
};

ostream &operator<<(ostream &os, const Point &p) {
    return os << "(" << p.x << ", " << p.y << ")";
}

string join(const vector<int> &v, char sep) {
    ostringstream out;
    for (size_t i = 0; i < v.size(); i++) {
        if (i > 0) out << sep;
        out << v[i];
    }
    return out.str();
}

int total(istream &in) {
    int sum = 0;
    int x;
    while (in >> x) {
        sum += x;
    }
    return sum;
}

void label(ostream &os, int n) {
    os << "#" << setw(3) << setfill('0') << n;
}

stringstream logbuf;

int main() {
    stringstream ss;
    ss << 12 << " " << 34 << " " << 5.5;
    cout << ss.str() << endl;
    int a;
    int b;
    double d;
    ss >> a >> b;
    ss >> d;
    cout << a + b << " " << d << " " << ss.eof() << ss.fail() << endl;
    string rest;
    ss >> rest;
    cout << ss.eof() << ss.fail() << ss.good() << endl;
    ss.clear();
    ss.str("7 x 9");
    int k = 0;
    ss >> k;
    cout << k << endl;
    ss >> k;
    cout << k << ss.fail() << ss.eof() << endl;
    ss.clear();
    string word;
    ss >> word >> k;
    cout << word << k << endl;

    vector<int> v = {3, 1, 4};
    cout << join(v, ',') << endl;

    istringstream in("10 20 30");
    cout << total(in) << endl;
    stringstream both("1 2");
    cout << total(both) << endl;

    string line = "name=taro;age=20;;city=kobe";
    istringstream fields(line);
    string field;
    while (getline(fields, field, ';')) {
        cout << "[" << field << "]";
    }
    cout << endl;

    istringstream text("first line\nsecond\n\nlast");
    string row;
    int count = 0;
    while (getline(text, row)) {
        count++;
        cout << count << ":" << row << endl;
    }

    ostringstream os;
    Point p = {1, 2};
    os << p << " ";
    label(os, 7);
    label(cout, 42);
    cout << endl;
    os << " " << fixed << setprecision(1) << 2.25 << " " << boolalpha << true;
    string s = os.str();
    cout << s << " " << s.size() << endl;
    os.str("");
    os << 'c' << "str" << string("ing");
    cout << os.str() << endl;

    ostream &ref = os;
    ref << "!";
    cout << os.str() << (os ? " ok" : " ng") << endl;

    logbuf << "log" << 1;
    cout << logbuf.str() << endl;

    istringstream nums("42 abc");
    int n = 0;
    if (nums >> n) cout << "n=" << n << endl;
    if (!(nums >> n)) cout << "not a number" << endl;

    stringstream conv;
    conv << 255;
    string str255;
    conv >> str255;
    cout << str255 + "!" << endl;
    stringstream rw("ab");
    rw << "X";
    cout << rw.str() << endl;
    char c1;
    char c2;
    rw >> c1 >> c2;
    cout << c1 << c2 << endl;

    istringstream flags("1 0 2");
    bool f1 = false;
    bool f2 = true;
    bool f3 = false;
    flags >> f1 >> f2;
    flags >> f3;
    cout << f1 << f2 << f3 << flags.fail() << !flags << endl;

    stringstream done("5");
    int five = 0;
    done >> five;
    cout << five << done.eof() << done.fail() << endl;
    done << "more";
    cout << done.str() << done.eof() << done.fail() << endl;
    done.clear();
    done << "67";
    cout << done.str() << endl;
    return 0;
}
