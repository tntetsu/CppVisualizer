#include <iostream>
using namespace std;

int total = 0;   // プログラムに 1 つだけ（どの関数からも見える）

int next_id() {
    static int count = 0;   // 呼び出しが終わっても残る（next_id の中だけで見える）
    count++;
    total++;
    return count;
}

int main() {
    int a = next_id();
    int b = next_id();
    int c = next_id();
    cout << a << " " << b << " " << c << endl;
    cout << "total: " << total << endl;
    return 0;
}
