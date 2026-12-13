// queue・stack・priority_queue・set（ADR-034）：queue の ( ) に数を書く（vector と違い、要素の数では作れない）
#include <iostream>
#include <queue>
using namespace std;
int main() {
    queue<int> q(5);
    cout << q.size() << endl;
    return 0;
}
